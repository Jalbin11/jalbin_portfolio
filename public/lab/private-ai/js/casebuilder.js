// Building a case from a document set with a small local model.
//
// The model is only asked to do narrow jobs it does reliably:
//   1. plan    suggest a few search queries                       (JSON)
//   2. read    judge one source at a time and quote it word for word (JSON)
//   3. write   summarise the verified findings, citing each one
// Code does the rest: searching every passage, checking each quote against
// the source, working out Bible verse references from the quote's position,
// and checking every citation in the final text.

import { embedQuery } from "./embed.js";
import { verifyQuote } from "./packs.js";
import { checkCitations } from "./citations.js";
import { GENERATION, stripThinking } from "./llm.js";

const PLAN_SCHEMA = {
  type: "object",
  properties: { queries: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 } },
  required: ["queries"],
};

// Quote first, then judge: the model commits to the source's own words
// before deciding what they show.
const READ_SCHEMA = {
  type: "object",
  properties: {
    quote: { type: "string" },
    stance: { type: "string", enum: ["supports", "against", "related", "unrelated"] },
    point: { type: "string" },
  },
  required: ["quote", "stance", "point"],
};

const READ_SYSTEM = `You help build a case from documents. You will see one source.
1. quote: copy the sentence or phrase from the source that matters most for the task, word for word. Copy, don't paraphrase.
2. stance: "supports" if it is evidence for the task's claim, even partial or indirect; "against" if it points the other way; "related" if it's on the topic but neither; "unrelated" only if it's about something else entirely.
3. point: one short sentence, under 20 words, saying what this source shows.
Reply only with JSON.`;

const HINT = {
  enron: "Use names, deal names, and words people would write in business email.",
  bible: "Use words that would appear in Bible verses. Include one query for the opposite view.",
  file: "Use words that would appear in the documents.",
};

async function json(engine, system, user, schema, maxTokens) {
  const r = await engine.chat.completions.create({
    ...GENERATION,
    max_tokens: maxTokens,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    response_format: { type: "json_object", schema: JSON.stringify(schema) },
  });
  const text = stripThinking(r.choices[0].message.content || "");
  try {
    return JSON.parse(text);
  } catch {
    const m = /\{[\s\S]*\}/.exec(text);
    if (m) try { return JSON.parse(m[0]); } catch {}
    return null;
  }
}

export async function retrieve(pack, searcher, queries, perQuery = 15) {
  const t0 = performance.now();
  const merged = new Map();
  for (const q of queries) {
    const vec = await embedQuery(q);
    const hits = searcher.hybrid(q, vec, perQuery);
    hits.forEach((h, rank) => {
      const key = pack.groupKey(h.i);
      const e = merged.get(key) || { i: h.i, score: 0, queries: 0 };
      e.score += 1 / (10 + rank);
      e.queries++;
      if (h.score > (e.best || 0)) { e.best = h.score; e.i = h.i; }
      merged.set(key, e);
    });
  }
  const list = [...merged.values()].sort((a, b) => b.score - a.score);
  return { list, ms: performance.now() - t0, scanned: pack.passages.length * queries.length };
}

export async function buildCase({ engine, pack, searcher, goal, budget = 12, onEvent, control }) {
  const started = performance.now();

  // 1. Plan
  onEvent({ type: "step", step: "plan" });
  const plan = await json(
    engine,
    "You plan searches over a document set. Reply only with JSON.",
    `Document set: ${pack.title}.\nTask: ${goal}\nWrite three short search queries, a few words each, that would find evidence for and against. ${HINT[pack.name] || ""}`,
    PLAN_SCHEMA,
    120
  );
  const queries = [goal, ...((plan?.queries || []).filter((q) => typeof q === "string" && q.trim()).slice(0, 4))];
  onEvent({ type: "plan", queries });

  // 2. Search every passage for every query
  onEvent({ type: "step", step: "search" });
  const { list, ms, scanned } = await retrieve(pack, searcher, queries, 25);
  const candidates = list.slice(0, budget);
  onEvent({ type: "search", ms, scanned, pool: list.length, reading: candidates.length });

  // 3. Read each candidate and quote it
  onEvent({ type: "step", step: "read" });
  const findings = [];
  const discarded = [];
  let irrelevant = 0;
  let read = 0;
  for (const c of candidates) {
    if (control.stopReading || control.cancelled) break;
    const reading = pack.readingFor(c.i);
    const t = performance.now();
    const r = await json(engine, READ_SYSTEM, `Task: ${goal}\n\nSource:\n${reading.header}\n${reading.text}`, READ_SCHEMA, 180);
    read++;
    const base = { reading: reading.id, date: reading.date, ms: performance.now() - t };
    if (!r || !r.stance || r.stance === "unrelated" || !r.quote?.trim()) {
      irrelevant++;
      onEvent({ type: "read", read, total: candidates.length, result: { ...base, stance: "unrelated" } });
      continue;
    }
    const check = verifyQuote(r.quote, reading.sourceText);
    const finding = {
      ...base,
      stance: r.stance,
      quote: r.quote.trim(),
      point: (r.point || "").trim(),
      check,
      cite: check === "absent" ? reading.id : pack.citeFor(reading, r.quote),
    };
    (check === "absent" ? discarded : findings).push(finding);
    onEvent({ type: "read", read, total: candidates.length, result: finding });
  }
  if (control.cancelled) return null;

  // 4. Write the case from verified findings only
  onEvent({ type: "step", step: "write" });
  const ordered = pack.dated ? [...findings].sort((a, b) => a.date.localeCompare(b.date)) : findings;
  let brief = "";
  let usage = null;
  if (ordered.length) {
    const lines = ordered.map(
      (f, n) => `${n + 1}. [${f.cite}]${f.date ? " " + f.date : ""} ${f.stance}: ${f.point} Quote: "${f.quote}"`
    );
    const stream = await engine.chat.completions.create({
      ...GENERATION,
      max_tokens: 420,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        {
          role: "system",
          content:
            "You write a short case from verified findings. Use only the findings given. " +
            "End every sentence with the ID of the finding it rests on, in square brackets, copied exactly from the findings list, for example [" +
            ordered[0].cite +
            "]. Use no IDs that aren't in the list. " +
            (pack.dated ? "Go in date order. " : "") +
            "Don't claim more than the quotes show; say \"suggests\" when a finding is indirect. If some findings point the other way, say so in one sentence. Four to six sentences, plain language, no headings or lists.",
        },
        { role: "user", content: `Task: ${goal}\n\nFindings:\n${lines.join("\n")}` },
      ],
    });
    for await (const chunk of stream) {
      const d = chunk.choices?.[0]?.delta?.content || "";
      if (d) {
        brief += d;
        onEvent({ type: "brief", text: stripThinking(brief) });
      }
      if (chunk.usage) usage = chunk.usage;
      if (control.cancelled) break;
    }
  }
  brief = stripThinking(brief).trim();
  const allowed = ordered.map((f) => f.cite);
  const statuses = checkCitations(brief, pack, allowed);
  return {
    goal,
    queries,
    scanned,
    pool: list.length,
    poolIdx: list.map((c) => c.i),
    read,
    irrelevant,
    findings: ordered,
    discarded,
    brief,
    statuses,
    allowed,
    seconds: (performance.now() - started) / 1000,
    usage,
  };
}

// One pass: search, show the model the top passages, have it answer with citations.
export async function quickAnswer({ engine, pack, searcher, question, onEvent, control }) {
  const t0 = performance.now();
  const { list, scanned } = await retrieve(pack, searcher, [question], 12);
  const readings = [];
  let chars = 0;
  for (const c of list.slice(0, 10)) {
    const r = pack.readingFor(c.i);
    const text = r.text.length > 700 ? r.text.slice(0, 700) + " […]" : r.text;
    chars += text.length + r.header.length;
    if (chars > 8000) break;
    readings.push({ ...r, text });
  }
  const stream = await engine.chat.completions.create({
    ...GENERATION,
    max_tokens: 320,
    stream: true,
    stream_options: { include_usage: true },
    messages: [
      {
        role: "system",
        content:
          "You answer questions using only the sources given. After each sentence, write the ID of the source it is based on in square brackets, copied exactly from the start of that source, for example [" +
          (readings[0]?.id || pack.idExample) +
          "]. Use no IDs that aren't in the sources. If the sources don't answer the question, say so. One to four sentences.",
      },
      { role: "user", content: `Sources:\n${readings.map((r) => `${r.header}\n${r.text}`).join("\n\n")}\n\nQuestion: ${question}` },
    ],
  });
  let text = "";
  let first = null;
  let usage = null;
  for await (const chunk of stream) {
    const d = chunk.choices?.[0]?.delta?.content || "";
    if (d) {
      if (first === null) first = performance.now() - t0;
      text += d;
      onEvent({ type: "brief", text: stripThinking(text) });
    }
    if (chunk.usage) usage = chunk.usage;
    if (control.cancelled) break;
  }
  text = stripThinking(text).trim();
  const allowed = readings.map((r) => r.id);
  return {
    question,
    brief: text,
    allowed,
    readings,
    scanned,
    statuses: checkCitations(text, pack, allowed),
    first: first / 1000,
    seconds: (performance.now() - t0) / 1000,
    usage,
  };
}
