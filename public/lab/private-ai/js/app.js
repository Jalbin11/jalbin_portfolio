import { startMeter, markReady, onChange, snapshot } from "./netmeter.js";
import { parseCSV, toMessages, Index, mentionedIds } from "./evidence.js";
import { checkCitations, renderAnswer, citeChip } from "./citations.js";
import { Chain } from "./chain.js";
import { sha256Hex, usingWebCrypto } from "./sha256.js";
import { MODELS, WEBLLM_VERSION, GENERATION, probeWebGPU, loadModel, SYSTEM_PROMPT, buildUserPrompt, stripThinking } from "./llm.js";

startMeter();

const $ = (id) => document.getElementById(id);
const SAMPLE_URL = "data/synthetic-construction-delay.csv";
const SAMPLE_QUESTIONS = [
  "Why was the steel delivery delayed?",
  "Did the owner's rep approve the Saturday crews?",
  "Was the notice of delay sent on time?",
  "How many rain days were there in April?",
  "What is the revised completion date?",
  "What does message M-0999 say?",
];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const state = {
  index: null,
  source: null,
  engine: null,
  modelInfo: null,
  gpu: null,
  busy: false,
  chain: new Chain(),
  sampleText: null,
  timings: {},
};

// Fetch the sample now, before anything is "ready", so loading it later
// doesn't count as a request made after the model is in memory.
const samplePromise = fetch(SAMPLE_URL)
  .then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  })
  .then((t) => (state.sampleText = t));

// ---------------- Network meter ----------------

onChange((s) => {
  const after = $("net-after");
  if (s.readyAt === null) {
    after.textContent = "–";
  } else {
    after.textContent = String(s.after.length);
    after.classList.toggle("bad", s.after.length > 0);
  }
  $("net-label").textContent =
    s.readyAt === null
      ? "Requests since the model loaded. Counting starts once something is ready."
      : `Requests since ${s.readyLabel}.`;
  $("net-before-sum").textContent = `Before that: ${s.before.length} request${s.before.length === 1 ? "" : "s"}`;
  fillNetList($("net-before"), groupByHost(s.before));
  fillNetList(
    $("net-after-list"),
    s.after.map((e) => ({ label: shortUrl(e.url), detail: e.type }))
  );
});

function groupByHost(list) {
  const m = new Map();
  for (const e of list) {
    const k = e.host === location.host ? "this site" : e.host || "other";
    const g = m.get(k) || { n: 0, bytes: 0 };
    g.n++;
    g.bytes += e.bytes;
    m.set(k, g);
  }
  return [...m].map(([host, g]) => ({ label: host, detail: `${g.n}` }));
}

function fillNetList(ul, items) {
  ul.textContent = "";
  for (const it of items) {
    const li = document.createElement("li");
    const a = document.createElement("span");
    a.textContent = it.label;
    const b = document.createElement("span");
    b.className = "muted";
    b.textContent = it.detail;
    li.append(a, b);
    ul.append(li);
  }
}

function shortUrl(u) {
  try {
    const x = new URL(u);
    return (x.host === location.host ? "" : x.host) + x.pathname.replace(/^.*\/(?=[^/]+\/[^/]+$)/, "…/");
  } catch {
    return u;
  }
}

$("net-test").addEventListener("click", async () => {
  try {
    await fetch(`ping.txt?t=${Date.now()}`, { cache: "no-store" });
  } catch {}
});

// ---------------- WebGPU probe ----------------

(async function initModelPanel() {
  const gpu = (state.gpu = await probeWebGPU());
  const note = $("gpu-note");
  if (!gpu.ok) {
    const why = {
      "no-api": "This browser doesn't expose WebGPU, which the model needs to run on your graphics chip.",
      "no-adapter": "This browser has WebGPU turned on but couldn't find a usable graphics adapter.",
      forced: "WebGPU is turned off for this visit (the page was opened with ?nogpu).",
      error: `WebGPU failed to start (${gpu.detail || "unknown error"}).`,
    }[gpu.reason];
    note.textContent = `${why} Questions are answered by keyword search over the same messages instead, with the same citation checks and log. Desktop Chrome or Edge can run the model.`;
    note.className = "small note";
    return;
  }
  note.textContent = gpu.f16
    ? "WebGPU is available. Pick a model and load it. Until then, questions use keyword search."
    : "WebGPU is available without 16-bit float support, so the 32-bit build of the model will be used. Until it loads, questions use keyword search.";
  const sel = $("model-select");
  MODELS.forEach((m, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = `${m.label}, about ${m.mb} MB (${m.note})`;
    sel.append(o);
  });
  sel.value = "0";
  $("model-controls").hidden = false;
})();

$("load-model").addEventListener("click", async () => {
  const m = MODELS[+$("model-select").value];
  const id = state.gpu.f16 ? m.id : m.f32;
  $("load-model").disabled = true;
  $("model-select").disabled = true;
  $("progress").hidden = false;
  const t0 = performance.now();
  let sawFetch = false;
  try {
    const engine = await loadModel(id, (r) => {
      if (/fetched/i.test(r.text)) sawFetch = true;
      $("bar-fill").style.width = `${Math.round((r.progress || 0) * 100)}%`;
      $("progress-text").textContent = r.text;
    });
    const secs = (performance.now() - t0) / 1000;
    state.engine = engine;
    state.modelInfo = { ...m, id };
    state.timings.load = secs;
    $("bar-fill").style.width = "100%";
    $("progress-text").textContent = `Ready. Loaded in ${secs.toFixed(1)} s${sawFetch ? " (includes download)" : ""}.`;
    $("mode-pill").textContent = m.label;
    $("mode-pill").classList.add("on");
    $("foot-model").textContent = m.label;
    $("model-controls").hidden = true;
    console.info("[private-ai] model ready", { id, seconds: +secs.toFixed(2), webllm: WEBLLM_VERSION });
    markReady("the model loaded");
    $("net-test").disabled = false;
  } catch (e) {
    console.error(e);
    $("progress-text").textContent = `The model couldn't load: ${e && e.message ? e.message : e}. Keyword search still works.`;
    $("load-model").disabled = false;
    $("model-select").disabled = false;
    if (!state.gpu.ok || !snapshot().readyAt) maybeReadyWithoutModel(true);
  }
});

function maybeReadyWithoutModel(force) {
  if (snapshot().readyAt !== null) return;
  if (force || (state.gpu && !state.gpu.ok)) {
    markReady("the evidence loaded (no model in this browser)");
    $("net-test").disabled = false;
  }
}

// ---------------- Evidence ----------------

$("load-sample").addEventListener("click", async () => {
  try {
    await samplePromise;
    await useEvidence(state.sampleText, "synthetic-construction-delay.csv", true);
  } catch (e) {
    showEvidenceError(`Couldn't load the sample: ${e.message}`);
  }
});

$("file-input").addEventListener("change", (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) readFile(f);
  e.target.value = "";
});

function readFile(f) {
  const reader = new FileReader();
  reader.onload = () => useEvidence(String(reader.result), f.name, false).catch((e) => showEvidenceError(e.message));
  reader.onerror = () => showEvidenceError("The file couldn't be read.");
  reader.readAsText(f);
}

let dragDepth = 0;
addEventListener("dragenter", (e) => {
  if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
  dragDepth++;
  $("drop-overlay").hidden = false;
});
addEventListener("dragleave", () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    $("drop-overlay").hidden = true;
  }
});
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  $("drop-overlay").hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f) readFile(f);
});

function showEvidenceError(msg) {
  const s = $("ev-summary");
  s.hidden = false;
  s.className = "ev-summary note";
  s.textContent = msg;
}

async function useEvidence(text, name, isSample) {
  const { messages, truncated } = toMessages(parseCSV(text));
  const index = new Index(messages);
  const fileHash = await sha256Hex(text);
  state.index = index;
  state.source = { name, isSample, fileHash };

  const senders = new Set(messages.map((m) => m.from).filter(Boolean));
  const times = messages.map((m) => m.time).filter(Boolean);
  const s = $("ev-summary");
  s.hidden = false;
  s.className = "ev-summary";
  s.textContent = "";
  const p1 = document.createElement("p");
  p1.innerHTML = "";
  p1.append(
    strong(`${messages.length} messages`),
    ` from ${name}${isSample ? " (synthetic)" : ""}` +
      (times.length ? `, ${times[0].slice(0, 10)} to ${times[times.length - 1].slice(0, 10)}` : "") +
      (senders.size ? `, ${senders.size} senders.` : ".") +
      (truncated ? " Only the first 5,000 rows were loaded." : "")
  );
  const p2 = document.createElement("p");
  p2.className = "small mono muted hash-line";
  p2.textContent = `File SHA-256 ${fileHash}`;
  s.append(p1, p2);

  $("ev-browse").hidden = false;
  renderMessageList($("ev-list"), messages.slice(0, 500));
  $("ev-filter").value = "";

  const q = $("question");
  q.disabled = false;
  q.placeholder = "Ask about the messages";
  $("ask-btn").disabled = false;
  renderSuggestions(isSample);

  await state.chain.append("evidence", {
    file: name,
    synthetic: isSample,
    messages: messages.length,
    fileSha256: fileHash,
  });
  renderChain();
  maybeReadyWithoutModel(false);
}

function strong(t) {
  const b = document.createElement("strong");
  b.textContent = t;
  return b;
}

$("ev-filter").addEventListener("input", (e) => {
  if (!state.index) return;
  const q = e.target.value.trim().toLowerCase();
  const all = state.index.messages;
  const list = q
    ? all.filter((m) => `${m.id} ${m.time} ${m.from} ${m.to} ${m.text}`.toLowerCase().includes(q))
    : all;
  renderMessageList($("ev-list"), list.slice(0, 500));
});

function renderMessageList(ol, msgs, highlightId) {
  ol.textContent = "";
  for (const m of msgs) ol.append(messageItem(m, m.id === highlightId));
}

function messageItem(m, highlight) {
  const li = document.createElement("li");
  li.className = "msg" + (highlight ? " hl" : "");
  li.id = highlight ? "" : "";
  const meta = document.createElement("div");
  meta.className = "msg-meta";
  const id = document.createElement("span");
  id.className = "mono msg-id";
  id.textContent = m.id;
  const rest = document.createElement("span");
  rest.className = "muted";
  rest.textContent = [m.time, m.from && (m.to ? `${m.from} → ${m.to}` : m.from), m.sourceId && `source id ${m.sourceId}`]
    .filter(Boolean)
    .join(" · ");
  meta.append(id, " ", rest);
  const body = document.createElement("p");
  body.textContent = m.text;
  li.append(meta, body);
  return li;
}

function openMessage(id) {
  if (!state.index) return;
  const list = state.index.neighbours(id, 2);
  renderMessageList($("dlg-list"), list, id);
  $("dlg-h").textContent = id;
  const d = $("msg-dialog");
  if (typeof d.showModal === "function") d.showModal();
  else d.setAttribute("open", "");
  const hl = $("dlg-list").querySelector(".hl");
  if (hl) hl.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
}

$("msg-dialog").addEventListener("click", (e) => {
  if (e.target === $("msg-dialog")) $("msg-dialog").close();
});

// ---------------- Asking ----------------

function renderSuggestions(isSample) {
  const box = $("suggest");
  box.textContent = "";
  if (!isSample) return;
  for (const q of SAMPLE_QUESTIONS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = q;
    b.addEventListener("click", () => {
      $("question").value = q;
      ask(q);
    });
    box.append(b);
  }
}

$("ask-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("question").value.trim();
  if (q) ask(q);
});
$("question").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("ask-form").requestSubmit ? $("ask-form").requestSubmit() : $("ask-form").dispatchEvent(new Event("submit"));
  }
});

async function ask(question) {
  if (!state.index || state.busy) return;
  state.busy = true;
  $("ask-btn").disabled = true;
  const card = answerCard(question);
  try {
    const result = state.engine ? await askModel(question, card) : askKeyword(question, card);
    await state.chain.append("qa", result);
    renderChain();
  } catch (e) {
    console.error(e);
    card.body.textContent = `Something went wrong: ${e && e.message ? e.message : e}`;
  } finally {
    state.busy = false;
    $("ask-btn").disabled = false;
  }
}

function answerCard(question) {
  const li = document.createElement("li");
  li.className = "answer";
  const q = document.createElement("p");
  q.className = "q";
  q.textContent = question;
  const body = document.createElement("div");
  body.className = "a";
  body.textContent = "…";
  const foot = document.createElement("div");
  foot.className = "a-foot small muted";
  li.append(q, body, foot);
  $("answers").append(li);
  li.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  return { li, body, foot };
}

function contextWithinBudget(question) {
  const ctx = state.index.context(question);
  const out = [];
  let chars = 0;
  for (const m of ctx) {
    const t = m.text.length > 500 ? { ...m, text: m.text.slice(0, 500) + "…" } : m;
    chars += t.text.length + 80;
    if (chars > 9000) break;
    out.push(t);
  }
  return out;
}

async function askModel(question, card) {
  const ctx = contextWithinBudget(question);
  const shownIds = ctx.map((m) => m.id);
  const t0 = performance.now();
  let first = null;
  let text = "";
  let usage = null;
  let pending = false;
  const paint = () => {
    pending = false;
    const shownText = stripThinking(text);
    const statuses = checkCitations(shownText, state.index, shownIds);
    renderAnswer(card.body, shownText || "…", state.index, statuses, openMessage);
  };
  const stream = await state.engine.chat.completions.create({
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(question, ctx) },
    ],
    stream: true,
    stream_options: { include_usage: true },
    ...GENERATION,
  });
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta?.content || "";
    if (delta) {
      if (first === null) first = performance.now() - t0;
      text += delta;
      if (!pending) {
        pending = true;
        requestAnimationFrame(paint);
      }
    }
    if (chunk.usage) usage = chunk.usage;
  }
  const total = performance.now() - t0;
  text = stripThinking(text).trim();
  const statuses = checkCitations(text, state.index, shownIds);
  renderAnswer(card.body, text, state.index, statuses, openMessage);
  const summary = summarise(statuses);
  const tok = usage?.completion_tokens;
  const footParts = [
    `${state.modelInfo.label} on this device`,
    `first word after ${(first / 1000).toFixed(1)} s`,
    `done in ${(total / 1000).toFixed(1)} s` + (tok ? ` (${tok} tokens, ${(tok / (total / 1000)).toFixed(0)}/s)` : ""),
  ];
  writeFoot(card, footParts, summary, ctx);
  if (state.timings.firstAnswer == null) {
    state.timings.firstAnswer = { ttft: first / 1000, total: total / 1000 };
    console.info("[private-ai] first answer", { ttftSeconds: +(first / 1000).toFixed(2), totalSeconds: +(total / 1000).toFixed(2), tokens: tok });
  }
  return {
    question,
    answer: text,
    mode: "model",
    model: state.modelInfo.id,
    shown: shownIds,
    cited: [...statuses].filter(([, s]) => s !== "missing").map(([id]) => id),
    struck: [...statuses].filter(([, s]) => s === "missing").map(([id]) => id),
  };
}

function askKeyword(question, card) {
  const t0 = performance.now();
  const asked = mentionedIds(question, state.index);
  const hits = asked.length ? [] : state.index.search(question, 6);
  const lines = [];
  for (const id of asked) {
    if (state.index.byId.has(id)) {
      const m = state.index.byId.get(id);
      lines.push(`You asked about [${id}]: "${m.text}"`);
    } else {
      lines.push(`You asked about [${id}], but no message has that ID.`);
    }
  }
  if (hits.length) {
    lines.push("Keyword search, not a written answer. The closest matching messages:");
    for (const h of hits) {
      const m = h.message;
      const who = m.from ? m.from.replace(/\s*\(.*\)$/, "") : "";
      const snip = m.text.length > 180 ? m.text.slice(0, 180) + "…" : m.text;
      lines.push(`[${m.id}] ${[m.time.slice(0, 10), who].filter(Boolean).join(", ")}: ${snip}`);
    }
  } else if (!asked.length) {
    lines.push("No messages matched those words. Try different terms, a name, or a date like April 14.");
  }
  const text = lines.join("\n");
  const statuses = checkCitations(text, state.index, null);
  card.body.textContent = "";
  for (const line of lines) {
    const p = document.createElement("p");
    renderAnswer(p, line, state.index, checkCitations(line, state.index, null), openMessage);
    card.body.append(p);
  }
  const ms = performance.now() - t0;
  writeFoot(card, [`Keyword search (no model)`, `${ms.toFixed(0)} ms`], summarise(statuses), null);
  return {
    question,
    answer: text,
    mode: "keyword",
    model: null,
    shown: hits.map((h) => h.message.id),
    cited: [...statuses].filter(([, s]) => s !== "missing").map(([id]) => id),
    struck: [...statuses].filter(([, s]) => s === "missing").map(([id]) => id),
  };
}

function summarise(statuses) {
  const c = { found: 0, weak: 0, outside: 0, missing: 0 };
  for (const s of statuses.values()) c[s]++;
  return c;
}

function writeFoot(card, parts, c, ctx) {
  card.foot.textContent = "";
  const line1 = document.createElement("p");
  line1.textContent = parts.join(" · ");
  const line2 = document.createElement("p");
  const total = c.found + c.weak + c.outside + c.missing;
  if (!total) {
    line2.textContent = "No citations in this answer, so nothing in it is backed by a message.";
    line2.className = "warn";
  } else {
    const bits = [`${total} citation${total === 1 ? "" : "s"} checked: ${c.found} found`];
    if (c.weak) bits.push(`${c.weak} with little in common with its sentence`);
    if (c.outside) bits.push(`${c.outside} real but not among the messages the model was shown`);
    if (c.missing) bits.push(`${c.missing} struck (no such message)`);
    line2.textContent = bits.join(", ") + ".";
    if (c.missing || c.outside || c.weak) line2.className = "warn";
  }
  card.foot.append(line1, line2);
  if (ctx) {
    const d = document.createElement("details");
    const s = document.createElement("summary");
    s.textContent = `Messages the model was shown (${ctx.length})`;
    const ol = document.createElement("ol");
    ol.className = "msg-list compact";
    for (const m of ctx) ol.append(messageItem(m));
    d.append(s, ol);
    card.foot.append(d);
  }
}

// ---------------- Log ----------------

function short(h) {
  return h.slice(0, 10) + "…";
}

function renderChain() {
  const ol = $("chain");
  ol.textContent = "";
  state.chain.entries.forEach((e, i) => ol.append(chainItem(e, i)));
  $("export-log").disabled = !state.chain.entries.length;
  verifyChain();
  ol.lastElementChild?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
}

function editableField(e) {
  return e.kind === "qa" ? "answer" : "fileSha256";
}

function chainItem(e, i) {
  const li = document.createElement("li");
  li.className = "entry";
  li.dataset.i = String(i);
  const head = document.createElement("div");
  head.className = "entry-head";
  const title = document.createElement("strong");
  title.textContent = `#${e.index} ${e.kind === "qa" ? "Question and answer" : "Evidence loaded"}`;
  const status = document.createElement("span");
  status.className = "entry-status";
  head.append(title, status);

  const body = document.createElement("div");
  body.className = "entry-body small";
  const summary = document.createElement("p");
  summary.className = "entry-summary";
  body.append(summary);
  fillSummary(summary, e);

  const ta = document.createElement("textarea");
  ta.className = "entry-edit mono";
  ta.rows = 4;
  ta.hidden = true;
  ta.setAttribute("aria-label", `Edit entry ${e.index}`);
  ta.value = String(e.data[editableField(e)]);
  ta.addEventListener("input", () => {
    e.data[editableField(e)] = ta.value;
    fillSummary(summary, e);
    verifyChain();
  });
  body.append(ta);

  const hashes = document.createElement("p");
  hashes.className = "mono hashes small";
  body.append(hashes);

  const actions = document.createElement("div");
  actions.className = "entry-actions";
  const edit = button("Edit", () => {
    ta.hidden = !ta.hidden;
    edit.textContent = ta.hidden ? "Edit" : "Hide editor";
    if (!ta.hidden) ta.focus();
  });
  const reseal = button("Recompute its hash", async () => {
    await state.chain.reseal(i);
    verifyChain();
  });
  reseal.title = "What someone covering up an edit would do next";
  const restore = button("Undo changes", () => {
    state.chain.restore(i);
    ta.value = String(e.data[editableField(e)]);
    fillSummary(summary, e);
    verifyChain();
  });
  actions.append(edit, reseal, restore);
  li.append(head, body, actions);
  return li;
}

function button(label, fn) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "link-btn";
  b.textContent = label;
  b.addEventListener("click", fn);
  return b;
}

function fillSummary(p, e) {
  const t = new Date(e.time).toLocaleTimeString();
  if (e.kind === "qa") {
    const a = e.data.answer.length > 160 ? e.data.answer.slice(0, 160) + "…" : e.data.answer;
    p.textContent = `${t} · ${e.data.mode}${e.data.struck.length ? ` · struck ${e.data.struck.join(", ")}` : ""}\nQ: ${e.data.question}\nA: ${a}`;
  } else {
    p.textContent = `${t} · ${e.data.file} · ${e.data.messages} messages\nfile ${short(e.data.fileSha256)}`;
  }
}

let verifyRun = 0;
async function verifyChain() {
  const run = ++verifyRun;
  const v = await state.chain.verify();
  if (run !== verifyRun) return;
  const items = $("chain").children;
  v.results.forEach((r, i) => {
    const li = items[i];
    if (!li) return;
    const e = state.chain.entries[i];
    li.classList.toggle("broken", !r.contentOk || !r.linkOk);
    li.classList.toggle("after-break", r.afterBreak && r.contentOk && r.linkOk);
    const st = li.querySelector(".entry-status");
    st.textContent = !r.contentOk
      ? "Changed after it was recorded"
      : !r.linkOk
        ? "Previous hash doesn't match"
        : r.afterBreak
          ? "Follows a broken entry"
          : "OK";
    li.querySelector(".hashes").textContent =
      `prev ${short(e.prev)}\nhash ${short(e.hash)}` + (!r.contentOk ? `\nnow  ${short(r.recomputed)}` : "");
    const dirty = JSON.stringify(e.data) !== JSON.stringify(e.original) || e.hash !== e.originalHash;
    li.querySelector(".entry-actions").children[2].hidden = !dirty;
    li.querySelector(".entry-actions").children[1].hidden = r.contentOk;
  });
  const pill = $("chain-pill");
  const n = v.results.length;
  if (!n) {
    pill.textContent = "Empty";
    pill.className = "pill";
  } else if (v.firstBreak >= 0) {
    pill.textContent = `Broken at #${v.firstBreak}`;
    pill.className = "pill bad";
  } else if (!v.headMatchesAnchor) {
    pill.textContent = "Doesn't match recorded head";
    pill.className = "pill bad";
  } else {
    pill.textContent = `Intact, ${n} entr${n === 1 ? "y" : "ies"}`;
    pill.className = "pill ok";
  }
  $("head-hash").textContent = v.head;
}

$("export-log").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state.chain.toJSON(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "private-ai-log.json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

if (!usingWebCrypto) console.info("[private-ai] Web Crypto unavailable, using the built-in SHA-256");

// Expose a small handle for checking timings from the console.
window.privateAI = { state, snapshot };
