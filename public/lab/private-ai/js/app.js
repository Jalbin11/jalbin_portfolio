import { startMeter, markReady, onChange, snapshot } from "./netmeter.js";
import { loadPack, FilePack } from "./packs.js";
import { Searcher } from "./search.js";
import { loadEmbedder, embedPassages, embedQuery } from "./embed.js";
import { parseCSV, toMessages } from "./evidence.js";
import { checkCitations, renderWithCitations, citeChip, tally, parseCitations } from "./citations.js";
import { buildCase, quickAnswer, retrieve } from "./casebuilder.js";
import { Chain } from "./chain.js";
import { sha256Hex } from "./sha256.js";
import { MODELS, WEBLLM_VERSION, probeWebGPU, loadModel } from "./llm.js";
import { spreadChart } from "./spread.js";

startMeter();

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const scrollOpts = { block: "nearest", behavior: reduceMotion ? "auto" : "smooth" };

const ABOUT = {
  enron:
    "Emails written by Enron employees between June 2000 and January 2002, from the corpus FERC made public during its investigation. This selection leans toward three stories: the Raptor and LJM partnerships Enron used to hedge its own investments, the company's fall in late 2001 (the Dynegy merger, the restatement, bankruptcy), and California power trading. About two thirds is ordinary business mail, so the model has to find the story. Personal messages were filtered out and phone numbers masked. Sources are cited as E-numbers.",
  bible:
    "The World English Bible, a modern public-domain translation: 66 books, 31,098 verses. The model reads three-verse passages. The verse reference attached to each quote is worked out by code from where the quote appears, so a finding can't point at a verse that doesn't contain it. A reference the model invents in its write-up, like a book that doesn't exist, is struck through.",
  file:
    "Your file. Each CSV row, or each paragraph of a text file, becomes an entry numbered D-0001, D-0002 and so on. The search model indexes it in this tab, which takes roughly a second per 20 passages. Nothing is uploaded.",
};

const EXAMPLES = {
  enron: [
    "Build the case that the Raptor deals were used to keep investment losses off Enron's books.",
    "Who raised concerns about Enron's accounting in 2001, and what did they say?",
    "What were employees told about Enron's stock in the fall of 2001?",
    "What happened with the Dynegy merger?",
  ],
  bible: [
    "Build the case that salvation is by grace through faith, not works.",
    "What does scripture say about caring for the poor?",
    "Does the Bible say \"God helps those who help themselves\"?",
    "Find passages for and against swearing oaths.",
    "What does Hezekiah 3:4 say?",
  ],
  file: [],
};

const state = {
  pack: null,
  searcher: null,
  engine: null,
  modelInfo: null,
  gpu: null,
  busy: false,
  chain: new Chain(),
  control: null,
  timings: {},
};

// ---------------- Network meter ----------------

onChange((s) => {
  const after = $("net-after");
  after.textContent = s.readyAt === null ? "–" : String(s.after.length);
  after.classList.toggle("bad", s.readyAt !== null && s.after.length > 0);
  $("net-label").textContent =
    s.readyAt === null
      ? "Requests since everything loaded. Counting starts once a document set is ready."
      : `Requests since ${s.readyLabel}.`;
  $("net-before-sum").textContent = `Downloads before that: ${s.before.length}`;
  fillNetList($("net-before"), groupByHost(s.before));
  fillNetList($("net-after-list"), s.after.map((e) => ({ label: shortUrl(e.url), detail: e.type })));
});

function groupByHost(list) {
  const m = new Map();
  for (const e of list) {
    const k = e.host === location.host ? "this site" : e.host || "other";
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].map(([label, n]) => ({ label, detail: String(n) }));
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

$("net-test").addEventListener("click", () => fetch(`ping.txt?t=${Date.now()}`, { cache: "no-store" }).catch(() => {}));

function ready() {
  const parts = [];
  if (state.pack) parts.push(state.pack.name === "file" ? "your file was indexed" : `the ${state.pack.name === "bible" ? "Bible" : "Enron"} set loaded`);
  if (state.engine) parts.push("the language model loaded");
  if (!parts.length) return;
  markReady(parts.join(" and "));
  $("net-test").disabled = false;
}

// ---------------- WebGPU and the language model ----------------

(async function initModelPanel() {
  const gpu = (state.gpu = await probeWebGPU());
  const note = $("gpu-note");
  if (!gpu.ok) {
    const why = {
      "no-api": "This browser doesn't offer WebGPU, which the language model needs.",
      "no-adapter": "This browser has WebGPU but couldn't find a usable graphics adapter.",
      forced: "WebGPU is turned off for this visit (the page was opened with ?nogpu).",
      error: `WebGPU failed to start (${gpu.detail || "unknown error"}).`,
    }[gpu.reason];
    note.textContent = `${why} Search still works: it finds the most relevant passages by meaning and shows them with citations, but nothing reads or writes them up. Current Chrome, Edge or Safari on a recent computer can run the model.`;
    note.className = "small note";
    $("mode-pill").textContent = "Unavailable";
    return;
  }
  note.textContent = gpu.f16
    ? "WebGPU is available, so the model can run on this device's graphics chip."
    : "WebGPU is available without 16-bit float support, so the 32-bit build of the model will be used.";
  const sel = $("model-select");
  MODELS.forEach((m, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = `${m.label}: ${(m.mb / 1000).toFixed(1)} GB download, needs about ${m.gpuGb} GB of GPU memory (${m.note})`;
    sel.append(o);
  });
  $("model-controls").hidden = false;
  updateAskButtons();
})();

$("load-model").addEventListener("click", async () => {
  const m = MODELS[+$("model-select").value];
  const id = state.gpu.f16 ? m.id : m.f32;
  $("load-model").disabled = true;
  $("model-select").disabled = true;
  $("progress").hidden = false;
  $("mode-pill").textContent = "Loading";
  const t0 = performance.now();
  let fetched = false;
  try {
    const engine = await loadModel(id, (r) => {
      if (/fetched/i.test(r.text)) fetched = true;
      const pct = Math.round((r.progress || 0) * 100);
      $("bar-fill").style.width = `${pct}%`;
      $("progress-text").textContent = r.text;
      $("mode-pill").textContent = `Loading ${pct}%`;
    });
    const secs = (performance.now() - t0) / 1000;
    state.engine = engine;
    state.modelInfo = { ...m, id };
    state.timings.modelLoad = secs;
    $("bar-fill").style.width = "100%";
    $("progress-text").textContent = `Ready. Loaded in ${secs.toFixed(1)} s${fetched ? ", including the download" : " from the browser cache"}.`;
    $("mode-pill").textContent = `${m.label} ready`;
    $("mode-pill").classList.add("on");
    $("model-controls").hidden = true;
    console.info("[private-ai] model ready", { id, seconds: +secs.toFixed(2), webllm: WEBLLM_VERSION });
    updateAskButtons();
    ready();
  } catch (e) {
    console.error(e);
    $("progress-text").textContent = `The model couldn't load: ${e?.message || e}. Search still works.`;
    $("mode-pill").textContent = "Failed";
    $("load-model").disabled = false;
    $("model-select").disabled = false;
  }
});

// ---------------- Document packs ----------------

for (const b of document.querySelectorAll("button.pack")) {
  b.addEventListener("click", () => choosePack(b.dataset.pack));
}

function setPackUI(name) {
  for (const p of document.querySelectorAll(".pack")) p.classList.toggle("on", p.dataset.pack === name);
}

function packStatus(text, cls = "") {
  const s = $("pack-status");
  s.textContent = text;
  s.className = "small " + cls;
}

function embedderProgress(p) {
  if (p.status === "progress" && p.file && /onnx/.test(p.file)) packStatus(`Downloading the search model: ${Math.round(p.progress || 0)}%`);
}

async function choosePack(name) {
  if (state.busy) return;
  state.busy = true;
  setPackUI(name);
  updateAskButtons();
  try {
    const t0 = performance.now();
    packStatus("Downloading the documents and the search model…");
    const [pack] = await Promise.all([loadPack(name), loadEmbedder(embedderProgress)]);
    packStatus("Indexing…");
    await new Promise((r) => setTimeout(r, 0));
    state.searcher = new Searcher(pack);
    state.pack = pack;
    await packReady(pack, performance.now() - t0, { file: `${name}/docs.json`, sha256: pack.sha256 });
  } catch (e) {
    console.error(e);
    packStatus(`Couldn't load this set: ${e?.message || e}`, "note");
  } finally {
    state.busy = false;
    updateAskButtons();
  }
}

async function packReady(pack, ms, logData) {
  $("pack-pill").textContent = pack.name === "file" ? "Your file" : pack.name === "bible" ? "Bible" : "Enron email";
  $("pack-pill").classList.add("on");
  packStatus(`${pack.stats()}. Ready in ${(ms / 1000).toFixed(1)} s.`);
  const about = $("pack-about");
  about.hidden = false;
  about.textContent = ABOUT[pack.name];
  renderExamples(pack.name);
  $("question").placeholder =
    pack.name === "bible" ? "A position to support from scripture, or a question" : "Something to establish, an incident to find, or a question";
  await state.chain.append("documents", { set: pack.title, passages: pack.passages.length, ...logData });
  renderChain();
  ready();
}

$("file-input").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  if (f) readFile(f);
  e.target.value = "";
});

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

function readFile(f) {
  const reader = new FileReader();
  reader.onload = () => useFile(f.name, String(reader.result));
  reader.onerror = () => packStatus("The file couldn't be read.", "note");
  reader.readAsText(f);
}

function fileDocs(name, text) {
  if (/\.csv$/i.test(name) || (text.split("\n", 1)[0].match(/,/g) || []).length >= 2) {
    const { messages } = toMessages(parseCSV(text), 3000);
    return messages.map((m) => ({ date: m.time.slice(0, 10), from: m.from, to: m.to, subject: "", body: m.text }));
  }
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 20)
    .slice(0, 3000)
    .map((body) => ({ date: "", from: "", to: "", subject: "", body }));
}

async function useFile(name, text) {
  if (state.busy) return;
  state.busy = true;
  setPackUI("file");
  updateAskButtons();
  try {
    const t0 = performance.now();
    const docs = fileDocs(name, text);
    if (!docs.length) throw new Error("No text was found in the file.");
    const width = Math.max(4, String(docs.length).length);
    docs.forEach((d, i) => (d.id = "D-" + String(i + 1).padStart(width, "0")));
    const pack = new FilePack(name, docs);
    packStatus("Loading the search model…");
    await loadEmbedder(embedderProgress);
    const texts = pack.passages.map((_, i) => pack.embedText(i));
    await embedPassages(texts, pack.vectors, pack.dims, (n, total) => packStatus(`Indexing in this tab: ${n} of ${total} passages`));
    state.searcher = new Searcher(pack);
    state.pack = pack;
    await packReady(pack, performance.now() - t0, { file: name, sha256: await sha256Hex(text) });
  } catch (e) {
    console.error(e);
    packStatus(`Couldn't use this file: ${e?.message || e}`, "note");
  } finally {
    state.busy = false;
    updateAskButtons();
  }
}

// ---------------- Asking ----------------

function renderExamples(name) {
  const box = $("suggest");
  box.textContent = "";
  for (const q of EXAMPLES[name] || []) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = q;
    b.addEventListener("click", () => {
      $("question").value = q;
      $("question").focus();
    });
    box.append(b);
  }
}

function updateAskButtons() {
  const havePack = !!state.pack && !state.busy;
  const haveModel = !!state.engine;
  $("question").disabled = !havePack;
  $("btn-search").disabled = !havePack;
  $("btn-case").disabled = !havePack || !haveModel;
  $("btn-quick").disabled = !havePack || !haveModel;
  const hint = $("ask-hint");
  if (!state.pack) hint.textContent = "";
  else if (haveModel)
    hint.textContent = `Build a case reads up to ${state.modelInfo.budget} sources one at a time, which takes a minute or two. Quick answer reads the top 10 at once.`;
  else if (state.gpu && !state.gpu.ok) hint.textContent = "Without a language model, Search only is available.";
  else hint.textContent = "Load the language model to build a case. Search only works now.";
}

$("ask-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("question").value.trim();
  if (!q || state.busy || !state.pack) return;
  const mode = e.submitter?.dataset.mode || (state.engine ? "case" : "search");
  run(mode, q);
});
$("question").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    const btn = state.engine ? $("btn-case") : $("btn-search");
    if (!btn.disabled) btn.click();
  }
});

async function run(mode, q) {
  state.busy = true;
  updateAskButtons();
  const control = (state.control = { stopReading: false, cancelled: false });
  const card = resultCard(q, mode);
  try {
    let entry;
    if (mode === "search") entry = await runSearch(q, card);
    else if (mode === "quick") entry = await runQuick(q, card, control);
    else entry = await runCase(q, card, control);
    if (entry) {
      await state.chain.append(mode === "case" ? "case" : mode === "quick" ? "answer" : "search", entry);
      renderChain();
    }
  } catch (e) {
    console.error(e);
    card.body.append(el("p", "note small", `Something went wrong: ${e?.message || e}`));
  } finally {
    state.busy = false;
    state.control = null;
    updateAskButtons();
  }
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function resultCard(q, mode) {
  const li = el("li", "answer");
  const head = el("div", "answer-head");
  head.append(el("span", "pill", { case: "Case", quick: "Quick answer", search: "Search" }[mode]), el("p", "q", q));
  const body = el("div", "answer-body");
  li.append(head, body);
  $("answers").prepend(li);
  li.scrollIntoView(scrollOpts);
  return { li, body };
}

function openSource(id) {
  if (!state.pack) return;
  $("dlg-h").textContent = id;
  const body = $("dlg-body");
  body.textContent = "";
  body.append(state.pack.render(id));
  const d = $("src-dialog");
  if (typeof d.showModal === "function") d.showModal();
  else d.setAttribute("open", "");
  body.querySelector(".hl")?.scrollIntoView({ block: "center" });
}
$("src-dialog").addEventListener("click", (e) => {
  if (e.target === $("src-dialog")) $("src-dialog").close();
});

function citeSummary(statuses) {
  const c = tally(statuses);
  const total = c.found + c.weak + c.outside + c.missing;
  if (!total) return { text: "No citations in this text, so none of it is backed by a source.", warn: true };
  const bits = [`${total} citation${total === 1 ? "" : "s"} checked: ${c.found} found`];
  if (c.weak) bits.push(`${c.weak} with little in common with its sentence`);
  if (c.outside) bits.push(`${c.outside} real but not among the sources given to the model`);
  if (c.missing) bits.push(`${c.missing} struck (no such source)`);
  return { text: bits.join(", ") + ".", warn: !!(c.weak || c.outside || c.missing) };
}

function mentionedRefs(q) {
  return parseCitations(q, state.pack).filter((p) => p.cite).map((p) => p.cite);
}

// --- Search only ---

async function runSearch(q, card) {
  const t0 = performance.now();
  const refs = mentionedRefs(q);
  for (const r of refs) {
    const p = el("p");
    if (r.bad) p.append("You asked about ", citeChip(r.id, "missing"), ", which doesn't exist in this set.");
    else p.append("You asked about ", citeChip(r.id, "found", openSource), ". Open it to read it.");
    card.body.append(p);
  }
  const { list, scanned } = await retrieve(state.pack, state.searcher, [q], 60);
  const hits = list.slice(0, 8);
  const ms = performance.now() - t0;
  card.body.append(el("p", "small muted", `Search only, nothing here was written by a model. Scored all ${scanned.toLocaleString()} passages in ${ms.toFixed(0)} ms. Closest matches:`));
  const ol = el("ol", "hits");
  const terms = new Set(q.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  const ids = [];
  for (const h of hits) {
    const r = state.pack.readingFor(h.i);
    const ref = state.pack.passageRef(h.i);
    ids.push(ref);
    const li = el("li");
    const meta = el("div", "hit-meta small");
    meta.append(citeChip(ref, "found", openSource));
    if (r.date) meta.append(" " + r.date);
    if (state.pack.name !== "bible") meta.append(" · " + r.header.split("|").slice(1).join("·").trim());
    const text = state.pack.passageText(h.i);
    li.append(meta, highlight(text.length > 420 ? text.slice(0, 420) + "…" : text, terms));
    ol.append(li);
  }
  card.body.append(ol);
  const where = state.pack.name === "bible" ? "across the Bible, Genesis to Revelation" : "over time";
  const chart = spreadChart(
    state.pack,
    list.map((c) => c.i),
    hits.map((h) => ({ cite: state.pack.passageRef(h.i), stance: "hit" })),
    openSource,
    `Where the matches sit ${where}. Bars: all ${list.length} candidates. Dots: the ${hits.length} shown above.`
  );
  if (chart) card.body.append(chart);
  return { question: q, mode: "search", set: state.pack.title, brief: ids.join(", "), cited: ids, struck: refs.filter((r) => r.bad).map((r) => r.id) };
}

function highlight(text, terms) {
  const p = el("p", "hit-text");
  for (const part of text.split(/(\W+)/)) {
    if (terms.has(part.toLowerCase())) p.append(el("mark", null, part));
    else p.append(part);
  }
  return p;
}

// --- Quick answer ---

async function runQuick(q, card, control) {
  const out = el("div", "brief", "Searching…");
  card.body.append(out);
  const res = await quickAnswer({
    engine: state.engine,
    pack: state.pack,
    searcher: state.searcher,
    question: q,
    control,
    onEvent: (ev) => {
      if (ev.type === "brief") renderWithCitations(out, ev.text || "…", state.pack, checkCitations(ev.text, state.pack, null), openSource);
    },
  });
  renderWithCitations(out, res.brief, state.pack, res.statuses, openSource);
  const s = citeSummary(res.statuses);
  const tok = res.usage?.completion_tokens;
  card.body.append(
    el("p", "small muted", `${state.modelInfo.label} on this device · searched ${res.scanned.toLocaleString()} passages · first word after ${res.first?.toFixed(1)} s · done in ${res.seconds.toFixed(1)} s${tok ? ` (${tok} tokens)` : ""}`),
    el("p", "small " + (s.warn ? "warn" : "muted"), s.text)
  );
  const d = el("details", "small");
  d.append(el("summary", null, `Sources the model was given (${res.readings.length})`));
  const ul = el("ul", "plain");
  for (const r of res.readings) {
    const li = el("li");
    li.append(citeChip(r.id, "found", openSource), " " + r.header.replace(/^\[[^\]]+\]\s*/, ""));
    ul.append(li);
  }
  d.append(ul);
  card.body.append(d);
  if (state.timings.firstQuick == null) {
    state.timings.firstQuick = { first: res.first, total: res.seconds };
    console.info("[private-ai] first quick answer", state.timings.firstQuick);
  }
  return logEntry(q, "quick", res.brief, res.statuses, []);
}

function logEntry(q, mode, brief, statuses, findings) {
  return {
    question: q,
    mode,
    model: state.modelInfo?.id || null,
    set: state.pack.title,
    brief,
    cited: [...statuses].filter(([, s]) => s !== "missing").map(([id]) => id),
    struck: [...statuses].filter(([, s]) => s === "missing").map(([id]) => id),
    findings: findings.map((f) => ({ cite: f.cite, stance: f.stance, quote: f.quote, check: f.check })),
  };
}

// --- Build a case ---

const STEP_LABELS = { plan: "Plan the searches", search: "Search every passage", read: "Read and quote the sources", write: "Write up the case" };

async function runCase(q, card, control) {
  const steps = el("ol", "steps");
  const stepEls = {};
  for (const [k, label] of Object.entries(STEP_LABELS)) {
    const li = el("li", "pending");
    li.append(el("strong", null, label), el("div", "step-detail small muted"));
    stepEls[k] = li;
    steps.append(li);
  }
  card.body.append(steps);
  const stopBtn = el("button", "btn small-btn", "Stop reading and write it up");
  stopBtn.type = "button";
  stopBtn.hidden = true;
  stopBtn.addEventListener("click", () => {
    control.stopReading = true;
    stopBtn.disabled = true;
  });
  stepEls.read.append(stopBtn);
  const readList = el("ul", "read-list small");
  stepEls.read.append(readList);
  const brief = el("div", "brief");
  stepEls.write.append(brief);

  let current = null;
  const setStep = (k) => {
    if (current) stepEls[current].className = "done";
    current = k;
    stepEls[k].className = "active";
  };
  const detail = (k, text) => (stepEls[k].querySelector(".step-detail").textContent = text);
  let kept = 0;
  let setAside = 0;

  const res = await buildCase({
    engine: state.engine,
    pack: state.pack,
    searcher: state.searcher,
    goal: q,
    budget: state.modelInfo.budget,
    control,
    onEvent: (ev) => {
      if (ev.type === "step") {
        setStep(ev.step);
        stopBtn.hidden = ev.step !== "read";
      } else if (ev.type === "plan") {
        const d = stepEls.plan.querySelector(".step-detail");
        d.textContent = "";
        ev.queries.forEach((x) => d.append(el("span", "qchip", x)));
      } else if (ev.type === "search") {
        detail("search", `Scored all ${state.pack.passages.length.toLocaleString()} passages against ${ev.scanned / state.pack.passages.length} queries in ${ev.ms.toFixed(0)} ms. ${ev.pool} candidates; reading the top ${ev.reading}.`);
      } else if (ev.type === "read") {
        const r = ev.result;
        if (r.stance !== "unrelated") r.check === "absent" ? setAside++ : kept++;
        detail("read", `Read ${ev.read} of ${ev.total} · kept ${kept} · quote not found ${setAside}`);
        const li = el("li", r.stance === "unrelated" ? "muted" : r.check === "absent" ? "bad" : "");
        li.append(el("span", "mono", r.cite || r.reading), ` ${r.stance}${r.check === "absent" ? ", quote not in source" : ""} · ${(r.ms / 1000).toFixed(1)} s`);
        readList.prepend(li);
      } else if (ev.type === "brief") {
        renderWithCitations(brief, ev.text || "…", state.pack, checkCitations(ev.text, state.pack, null), openSource);
      }
    },
  });
  if (!res) return null;
  if (current) stepEls[current].className = "done";
  stopBtn.remove();
  if (res.brief) renderWithCitations(brief, res.brief, state.pack, res.statuses, openSource);
  else brief.textContent = "None of the sources read had a checkable quote that bears on this, so there's no case to write. Try rewording, or use Search only to look around.";

  const where = state.pack.name === "bible" ? "across the Bible, Genesis to Revelation" : "over time";
  const chart = spreadChart(
    state.pack,
    res.poolIdx,
    res.findings,
    openSource,
    `Where the evidence sits ${where}. Bars: where the ${res.pool} search candidates came from. Dots: the ${res.findings.length} quotes used, green for supporting, red for pointing the other way, grey for context. Select a dot to open its source.`
  );
  if (chart) card.body.append(chart);

  const findings = el("div", "findings");
  for (const [stance, title] of [["supports", "Supporting"], ["against", "Pointing the other way"], ["related", "Related context"]]) {
    const fs = res.findings.filter((f) => f.stance === stance);
    if (!fs.length) continue;
    findings.append(el("h3", null, `${title} (${fs.length})`));
    const ul = el("ul", "finding-list");
    for (const f of fs) ul.append(findingItem(f));
    findings.append(ul);
  }
  if (res.discarded.length) {
    const d = el("details", "small");
    d.append(el("summary", null, `Quotes that couldn't be found in their source (${res.discarded.length}), left out of the case`));
    const ul = el("ul", "finding-list");
    for (const f of res.discarded) ul.append(findingItem(f, true));
    d.append(ul);
    findings.append(d);
  }
  card.body.append(findings);
  const s = citeSummary(res.statuses);
  card.body.append(
    el("p", "small muted", `${state.modelInfo.label} on this device · ${res.read} sources read, ${res.findings.length} kept with checked quotes, ${res.discarded.length} set aside, ${res.irrelevant} unrelated · ${res.seconds.toFixed(0)} s in all`),
    el("p", "small " + (s.warn ? "warn" : "muted"), "Write-up: " + s.text)
  );
  if (state.timings.firstCase == null) {
    state.timings.firstCase = { seconds: res.seconds, read: res.read, kept: res.findings.length };
    console.info("[private-ai] first case", state.timings.firstCase);
  }
  return logEntry(q, "case", res.brief, res.statuses, res.findings);
}

function findingItem(f, discarded = false) {
  const li = el("li", "finding" + (discarded ? " discarded" : ""));
  const top = el("div", "finding-top small");
  top.append(citeChip(f.cite, discarded ? "outside" : "found", openSource));
  if (f.date) top.append(" " + f.date);
  top.append(" ", el("span", "badge " + f.check, { exact: "quote matches source", close: "close to source wording", absent: "not in source" }[f.check]));
  li.append(top, el(discarded ? "s" : "blockquote", "quote", `“${f.quote}”`));
  if (f.point) li.append(el("p", "small muted", f.point));
  return li;
}

// ---------------- Log ----------------

const short = (h) => String(h).slice(0, 10) + "…";
const KIND_LABEL = { documents: "Documents loaded", case: "Case", answer: "Quick answer", search: "Search" };
const editableField = (e) => (e.kind === "documents" ? "sha256" : "brief");

function renderChain() {
  const ol = $("chain");
  ol.textContent = "";
  state.chain.entries.forEach((e, i) => ol.append(chainItem(e, i)));
  $("export-log").disabled = !state.chain.entries.length;
  verifyChain();
  ol.lastElementChild?.scrollIntoView(scrollOpts);
}

function chainItem(e, i) {
  const li = el("li", "entry");
  const head = el("div", "entry-head");
  head.append(el("strong", null, `#${e.index} ${KIND_LABEL[e.kind] || e.kind}`), el("span", "entry-status"));
  const body = el("div", "entry-body small");
  const summary = el("p", "entry-summary");
  body.append(summary);
  fillSummary(summary, e);
  const ta = el("textarea", "entry-edit mono");
  ta.rows = 4;
  ta.hidden = true;
  ta.setAttribute("aria-label", `Edit entry ${e.index}`);
  ta.value = String(e.data[editableField(e)] ?? "");
  ta.addEventListener("input", () => {
    e.data[editableField(e)] = ta.value;
    fillSummary(summary, e);
    verifyChain();
  });
  body.append(ta, el("p", "mono hashes small"));
  const actions = el("div", "entry-actions");
  const edit = linkBtn("Edit", () => {
    ta.hidden = !ta.hidden;
    edit.textContent = ta.hidden ? "Edit" : "Hide editor";
    if (!ta.hidden) ta.focus();
  });
  const reseal = linkBtn("Recompute its hash", async () => {
    await state.chain.reseal(i);
    verifyChain();
  });
  reseal.title = "What someone covering up an edit would do next";
  const restore = linkBtn("Undo changes", () => {
    state.chain.restore(i);
    ta.value = String(e.data[editableField(e)] ?? "");
    fillSummary(summary, e);
    verifyChain();
  });
  actions.append(edit, reseal, restore);
  li.append(head, body, actions);
  return li;
}

function linkBtn(label, fn) {
  const b = el("button", "link-btn", label);
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}

function fillSummary(p, e) {
  const t = new Date(e.time).toLocaleTimeString();
  const d = e.data;
  if (e.kind === "documents") {
    p.textContent = `${t} · ${d.set} · ${d.passages.toLocaleString()} passages\nSHA-256 ${short(d.sha256)}`;
  } else {
    const b = String(d.brief || "");
    const extra = d.findings?.length ? ` · ${d.findings.length} quoted findings` : "";
    p.textContent = `${t}${extra}${d.struck?.length ? ` · struck ${d.struck.join(", ")}` : ""}\nQ: ${d.question}\n${b.length > 180 ? b.slice(0, 180) + "…" : b}`;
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
    li.querySelector(".entry-status").textContent = !r.contentOk
      ? "Changed after it was recorded"
      : !r.linkOk
        ? "Previous hash doesn't match"
        : r.afterBreak
          ? "Follows a broken entry"
          : "OK";
    li.querySelector(".hashes").textContent = `prev ${short(e.prev)}\nhash ${short(e.hash)}` + (!r.contentOk ? `\nnow  ${short(r.recomputed)}` : "");
    const dirty = JSON.stringify(e.data) !== JSON.stringify(e.original) || e.hash !== e.originalHash;
    const acts = li.querySelector(".entry-actions").children;
    acts[2].hidden = !dirty;
    acts[1].hidden = r.contentOk;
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
  a.download = "private-case-log.json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

window.privateAI = { state, snapshot, embedQuery };
