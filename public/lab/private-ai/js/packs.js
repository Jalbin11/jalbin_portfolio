// Document packs. Each pack knows how to load itself, label passages, parse
// and validate its own citation format, and show a source in context.
//   enron  E-01234            one email
//   bible  John 3:16, Romans 8:28-30
//   file   D-0001             a row or paragraph from the visitor's own file

import { sha256Hex } from "./sha256.js";

const BASE = "data/";

export async function loadPack(name, onStep) {
  onStep?.("Downloading documents");
  const [docsText, meta, vec] = await Promise.all([
    fetch(`${BASE}${name}/docs.json`).then(ok).then((r) => r.text()),
    fetch(`${BASE}${name}/passages.json`).then(ok).then((r) => r.json()),
    fetch(`${BASE}${name}/vectors.bin`).then(ok).then((r) => r.arrayBuffer()),
  ]);
  const docs = JSON.parse(docsText);
  const vectors = new Int8Array(vec);
  if (vectors.length !== meta.passages.length * meta.dims) throw new Error("Vector file doesn't match passage list.");
  const pack = name === "bible" ? new BiblePack(docs, meta, vectors) : new EnronPack(docs, meta, vectors);
  pack.sha256 = await sha256Hex(docsText);
  pack.bytes = docsText.length + vec.byteLength;
  return pack;
}

function ok(r) {
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${r.url}`);
  return r;
}

// ---------- Shared text helpers ----------

export function norm(s) {
  return s
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^a-z0-9'$%.,;:!?()\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (s) => norm(s).split(/[^a-z0-9']+/).filter((w) => w.length > 2);

// "exact": the quote appears word for word (ignoring case, quote marks, spacing).
// "close": at least 85% of its words appear in the source; shown with a note.
// "absent": treated as made up.
export function verifyQuote(quote, source) {
  const q = norm(quote).replace(/^["'.,;: ]+|["'.,;: ]+$/g, "").replace(/\s*\.\.\.\s*|\s*…\s*/g, " ");
  if (q.length < 8) return "absent";
  const s = norm(source);
  if (s.includes(q)) return "exact";
  // Allow an ellipsis-joined quote: every piece must be present.
  const pieces = norm(quote).split(/\s*(?:\.\.\.|…)\s*/).filter((p) => p.length > 6);
  if (pieces.length > 1 && pieces.every((p) => s.includes(p))) return "exact";
  const qw = words(q);
  if (qw.length < 4) return "absent";
  const sw = new Set(words(s));
  const hit = qw.filter((w) => sw.has(w)).length / qw.length;
  return hit >= 0.85 ? "close" : "absent";
}

// ---------- Enron ----------

class EnronPack {
  constructor(docs, meta, vectors) {
    this.name = "enron";
    this.title = docs.title;
    this.source = docs.source;
    this.unit = "email";
    this.docs = docs.docs;
    this.byId = new Map(this.docs.map((d) => [d.id, d]));
    this.passages = meta.passages;
    this.dims = meta.dims;
    this.vectors = vectors;
    this.citeRegex = /\bE-?(\d{1,5})\b/g;
    this.idExample = "E-00042";
    this.dated = true;
  }
  stats() {
    const senders = new Set(this.docs.map((d) => d.from));
    return `${this.docs.length.toLocaleString()} emails from ${senders.size.toLocaleString()} senders, ${this.docs[0].date} to ${this.docs[this.docs.length - 1].date}, split into ${this.passages.length.toLocaleString()} passages`;
  }
  passageText(i) {
    const p = this.passages[i];
    return this.byId.get(p.doc).body.slice(p.s, p.e).trim();
  }
  passageSearchText(i) {
    const p = this.passages[i];
    const d = this.byId.get(p.doc);
    return `${d.subject} ${d.from} ${this.passageText(i)}`;
  }
  groupKey(i) {
    return this.passages[i].doc;
  }
  passageRef(i) {
    return this.passages[i].doc;
  }
  // What the model reads for a candidate: the whole email (capped).
  readingFor(i) {
    const d = this.byId.get(this.passages[i].doc);
    const body = d.body.length > 1800 ? d.body.slice(0, 1800) + " […]" : d.body;
    return {
      id: d.id,
      date: d.date,
      header: `[${d.id}] ${d.date} | From ${d.from} to ${d.to.join(", ")}${d.toMore ? ` and ${d.toMore} more` : ""} | Subject: ${d.subject || "(none)"}`,
      text: body,
      sourceText: `${d.subject}\n${d.body}`,
    };
  }
  citeFor(reading /*, quote */) {
    return reading.id;
  }
  normalize(match) {
    return "E-" + String(parseInt(match[1], 10)).padStart(5, "0");
  }
  exists(id) {
    return this.byId.has(id);
  }
  sourceText(id) {
    const d = this.byId.get(id);
    return d ? `${d.subject}\n${d.body}` : "";
  }
  dateOf(id) {
    return this.byId.get(id)?.date || "";
  }
  render(id) {
    const d = this.byId.get(id);
    const box = document.createElement("div");
    box.className = "source";
    const meta = document.createElement("p");
    meta.className = "small muted";
    meta.textContent = `${d.date} · From ${d.from} to ${d.to.join(", ")}${d.toMore ? ` and ${d.toMore} more` : ""}`;
    const subj = document.createElement("p");
    subj.className = "source-subject";
    subj.textContent = d.subject || "(no subject)";
    const body = document.createElement("pre");
    body.className = "source-body";
    body.textContent = d.body;
    box.append(meta, subj, body);
    return box;
  }
}

// ---------- Bible ----------

const EXTRA_ALIASES = {
  ge: 0, gn: 0, ex: 1, exod: 1, lv: 2, nm: 3, dt: 4, deut: 4, josh: 5, jdg: 6, judg: 6, rth: 7,
  ps: 18, psa: 18, psalm: 18, pss: 18, prv: 19, pr: 19, prov: 19, eccl: 20, qoh: 20,
  song: 21, "song of songs": 21, sos: 21, canticles: 21, isa: 22, is: 22, jer: 23, lam: 24,
  ezek: 25, eze: 25, ezk: 25, dan: 26, dn: 26, hos: 27, joel: 28, am: 29, obad: 30, ob: 30, jon: 31, jnh: 31,
  mic: 32, nah: 33, hab: 34, zeph: 35, zep: 35, hag: 36, zech: 37, zec: 37, mal: 38,
  matt: 39, mt: 39, mk: 40, mrk: 40, lk: 41, luk: 41, jn: 42, jhn: 42, ac: 43, rom: 44, ro: 44, rm: 44,
  gal: 47, eph: 48, phil: 49, php: 49, col: 50, titus: 55, tit: 55, philem: 56, phlm: 56, phm: 56,
  heb: 57, jas: 58, jm: 58, jude: 64, jud: 64, rev: 65, rv: 65, revelations: 65, apocalypse: 65,
};

class BiblePack {
  constructor(docs, meta, vectors) {
    this.name = "bible";
    this.title = docs.title;
    this.source = docs.source;
    this.unit = "verse";
    this.books = docs.books;
    this.verses = docs.verses;
    this.passages = meta.passages;
    this.dims = meta.dims;
    this.vectors = vectors;
    this.dated = false;
    this.idExample = "John 3:16";
    this.index = new Map(this.verses.map((v, i) => [`${v.b}:${v.c}:${v.v}`, i]));
    this.alias = new Map();
    this.books.forEach((name, b) => {
      const n = name.toLowerCase();
      const variants = [n, n.replace(/\s+/g, ""), n.slice(0, 3), n.slice(0, 4)];
      const m = /^([123]) (.+)$/.exec(n);
      if (m) for (const len of [2, 3, 4]) variants.push(`${m[1]} ${m[2].slice(0, len)}`, `${m[1]}${m[2].slice(0, len)}`);
      for (const v of variants) if (!this.alias.has(v)) this.alias.set(v, b);
    });
    for (const [k, b] of Object.entries(EXTRA_ALIASES)) this.alias.set(k, b);
    // "1 Jn", "2 Pet" etc.
    const numbered = { "1 jn": 61, "2 jn": 62, "3 jn": 63, "1 pet": 59, "2 pet": 60, "1 pe": 59, "2 pe": 60, "1 sam": 8, "2 sam": 9, "1 kgs": 10, "2 kgs": 11, "1 chr": 12, "2 chr": 13, "1 cor": 45, "2 cor": 46, "1 thess": 51, "2 thess": 52, "1 thes": 51, "2 thes": 52, "1 tim": 53, "2 tim": 54 };
    for (const [k, b] of Object.entries(numbered)) {
      this.alias.set(k, b);
      this.alias.set(k.replace(" ", ""), b);
    }
    // Book names (including made-up ones) followed by chapter:verse, with an optional range.
    this.citeRegex = /\b((?:[1-3]\s?)?[A-Z][a-z]+\.?(?:\s(?:of\s)?[A-Z][a-z]+)?)\s(\d{1,3}):(\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?/g;
  }
  stats() {
    return `${this.verses.length.toLocaleString()} verses in ${this.books.length} books, split into ${this.passages.length.toLocaleString()} three-verse passages`;
  }
  ref(i, j = i) {
    const a = this.verses[i];
    const b = this.verses[j];
    const book = this.books[a.b];
    if (i === j) return `${book} ${a.c}:${a.v}`;
    if (a.c === b.c) return `${book} ${a.c}:${a.v}-${b.v}`;
    return `${book} ${a.c}:${a.v}-${b.c}:${b.v}`;
  }
  passageText(i) {
    const p = this.passages[i];
    return this.verses.slice(p.from, p.to + 1).map((v) => v.t).join(" ");
  }
  passageSearchText(i) {
    const p = this.passages[i];
    return `${this.books[this.verses[p.from].b]} ${this.passageText(i)}`;
  }
  groupKey(i) {
    return i;
  }
  passageRef(i) {
    return this.ref(this.passages[i].from, this.passages[i].to);
  }
  // The model reads the window plus one verse either side, verse-numbered.
  readingFor(i) {
    const p = this.passages[i];
    let a = p.from;
    let b = p.to;
    if (a > 0 && this.verses[a - 1].b === this.verses[a].b) a--;
    if (b < this.verses.length - 1 && this.verses[b + 1].b === this.verses[b].b) b++;
    const lines = [];
    for (let k = a; k <= b; k++) lines.push(`(${this.verses[k].c}:${this.verses[k].v}) ${this.verses[k].t}`);
    return {
      id: this.ref(a, b),
      date: "",
      header: `[${this.ref(a, b)}] World English Bible`,
      text: lines.join("\n"),
      sourceText: this.verses.slice(a, b + 1).map((v) => v.t).join(" "),
      span: [a, b],
    };
  }
  // The citation for a finding is worked out from where the quote sits,
  // not taken from the model.
  citeFor(reading, quote) {
    const [a, b] = reading.span;
    const q = norm(quote).replace(/^["'.,;: ]+|["'.,;: ]+$/g, "");
    let best = null;
    for (let i = a; i <= b; i++) {
      for (let j = i; j <= Math.min(b, i + 3); j++) {
        const text = norm(this.verses.slice(i, j + 1).map((v) => v.t).join(" "));
        if (text.includes(q)) {
          if (!best || j - i < best[1] - best[0]) best = [i, j];
          break;
        }
      }
    }
    if (!best) {
      // Close quote: pick the verse sharing the most words.
      const qw = new Set(words(q));
      let top = -1;
      for (let i = a; i <= b; i++) {
        const n = words(this.verses[i].t).filter((w) => qw.has(w)).length;
        if (n > top) { top = n; best = [i, i]; }
      }
    }
    return this.ref(best[0], best[1]);
  }
  normalize(match) {
    const raw = match[1].toLowerCase().replace(/\.$/, "").replace(/\s+/g, " ");
    const b = this.alias.has(raw) ? this.alias.get(raw) : this.alias.get(raw.replace(/\s/g, ""));
    if (b === undefined) {
      // Looks like "Name 3:4". Treat as a citation only if the name is plausibly a book.
      if (/^(at|by|in|on|to|from|around|about|before|after|until|since|and|or|the|of|chapter|verse)$/i.test(raw)) return null;
      return { id: `${match[1]} ${match[2]}:${match[3]}${match[4] ? "-" + match[4] : ""}`, bad: true };
    }
    const c = +match[2];
    const v = +match[3];
    const w = match[4] ? +match[4] : v;
    const i = this.index.get(`${b}:${c}:${v}`);
    const j = this.index.get(`${b}:${c}:${w}`);
    if (i === undefined || j === undefined || j < i) return { id: `${this.books[b]} ${c}:${v}${match[4] ? "-" + w : ""}`, bad: true };
    return { id: this.ref(i, j), span: [i, j] };
  }
  exists(id) {
    return !!this.parseRef(id);
  }
  parseRef(id) {
    this.citeRegex.lastIndex = 0;
    const m = this.citeRegex.exec(id);
    this.citeRegex.lastIndex = 0;
    if (!m) return null;
    const r = this.normalize(m);
    return r && !r.bad ? r : null;
  }
  sourceText(id) {
    const r = this.parseRef(id);
    return r ? this.verses.slice(r.span[0], r.span[1] + 1).map((v) => v.t).join(" ") : "";
  }
  dateOf() {
    return "";
  }
  render(id) {
    const r = this.parseRef(id);
    const box = document.createElement("div");
    box.className = "source";
    if (!r) return box;
    const [i, j] = r.span;
    const first = this.verses[i];
    const ol = document.createElement("ol");
    ol.className = "verses";
    for (let k = Math.max(0, i - 3); k <= Math.min(this.verses.length - 1, j + 3); k++) {
      const v = this.verses[k];
      if (v.b !== first.b) continue;
      const li = document.createElement("li");
      if (k >= i && k <= j) li.className = "hl";
      const n = document.createElement("span");
      n.className = "mono muted";
      n.textContent = `${v.c}:${v.v} `;
      li.append(n, v.t);
      ol.append(li);
    }
    const note = document.createElement("p");
    note.className = "small muted";
    note.textContent = "World English Bible (public domain).";
    box.append(ol, note);
    return box;
  }
}

// ---------- The visitor's own file ----------

export class FilePack {
  constructor(name, docs) {
    this.name = "file";
    this.title = name;
    this.source = "Your file, read in this tab";
    this.unit = "entry";
    this.docs = docs; // [{id, date, from, to, subject, body}]
    this.byId = new Map(docs.map((d) => [d.id, d]));
    this.dims = 384;
    this.dated = docs.some((d) => d.date);
    this.idExample = "D-0001";
    this.citeRegex = /\bD-?(\d{1,5})\b/g;
    this.width = Math.max(4, String(docs.length).length);
    this.passages = [];
    for (const d of docs) {
      let start = 0;
      let n = 0;
      while (start < d.body.length && n < 6) {
        let end = Math.min(d.body.length, start + 700);
        if (end < d.body.length) {
          const sent = d.body.lastIndexOf(". ", end);
          if (sent > start + 300) end = sent + 1;
        }
        this.passages.push({ doc: d.id, s: start, e: end });
        start = end;
        n++;
      }
    }
    this.vectors = new Int8Array(this.passages.length * this.dims);
  }
  stats() {
    return `${this.docs.length.toLocaleString()} entries, ${this.passages.length.toLocaleString()} passages, held in this tab only`;
  }
  embedText(i) {
    const p = this.passages[i];
    const d = this.byId.get(p.doc);
    return `${d.subject ? d.subject + "\n" : ""}${d.body.slice(p.s, p.e)}`;
  }
}
Object.assign(FilePack.prototype, {
  passageText: EnronPack.prototype.passageText,
  passageSearchText: EnronPack.prototype.passageSearchText,
  groupKey: EnronPack.prototype.groupKey,
  passageRef: EnronPack.prototype.passageRef,
  citeFor: EnronPack.prototype.citeFor,
  exists: EnronPack.prototype.exists,
  sourceText: EnronPack.prototype.sourceText,
  dateOf: EnronPack.prototype.dateOf,
  readingFor(i) {
    const d = this.byId.get(this.passages[i].doc);
    const body = d.body.length > 1800 ? d.body.slice(0, 1800) + " […]" : d.body;
    const who = [d.from && `From ${d.from}`, d.to && `to ${d.to}`].filter(Boolean).join(" ");
    return {
      id: d.id,
      date: d.date,
      header: `[${d.id}]${d.date ? " " + d.date : ""}${who ? " | " + who : ""}${d.subject ? " | " + d.subject : ""}`,
      text: body,
      sourceText: `${d.subject || ""}\n${d.body}`,
    };
  },
  normalize(match) {
    return "D-" + String(parseInt(match[1], 10)).padStart(this.width, "0");
  },
  render(id) {
    const d = this.byId.get(id);
    const box = document.createElement("div");
    box.className = "source";
    const meta = document.createElement("p");
    meta.className = "small muted";
    meta.textContent = [d.date, d.from && (d.to ? `${d.from} → ${d.to}` : d.from)].filter(Boolean).join(" · ");
    const body = document.createElement("pre");
    body.className = "source-body";
    body.textContent = (d.subject ? d.subject + "\n\n" : "") + d.body;
    box.append(meta, body);
    return box;
  },
});
