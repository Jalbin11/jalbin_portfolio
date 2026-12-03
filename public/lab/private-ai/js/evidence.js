// Loading, parsing and searching the evidence set.
// Each message gets a stable ID (M-0001, M-0002, ...) in file order. If the
// CSV had its own ID column, that value is kept as sourceId.

export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

const COLS = {
  id: ["id", "message_id", "msg_id", "messageid", "uid"],
  time: ["timestamp", "time", "date", "datetime", "sent", "sent_at", "created_at"],
  from: ["from", "sender", "author", "name", "from_name", "speaker"],
  to: ["to", "recipient", "recipients", "thread", "chat", "conversation", "channel"],
  text: ["text", "body", "message", "content", "msg", "message_text"],
};

export function toMessages(rows, maxRows = 5000) {
  if (!rows.length) throw new Error("The file is empty.");
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const find = (names) => header.findIndex((h) => names.includes(h));
  let idx = { id: find(COLS.id), time: find(COLS.time), from: find(COLS.from), to: find(COLS.to), text: find(COLS.text) };
  let body = rows.slice(1);
  if (idx.text < 0) {
    // No recognised header. Treat every row as data and use the column with
    // the longest average content as the message text.
    body = rows;
    const width = Math.max(...rows.map((r) => r.length));
    let best = 0, bestLen = -1;
    for (let c = 0; c < width; c++) {
      const avg = rows.reduce((s, r) => s + (r[c] || "").length, 0) / rows.length;
      if (avg > bestLen) { bestLen = avg; best = c; }
    }
    idx = { id: -1, time: -1, from: -1, to: -1, text: best };
  }
  const truncated = body.length > maxRows;
  body = body.slice(0, maxRows);
  const width = String(body.length).length > 4 ? String(body.length).length : 4;
  const msgs = body
    .map((r) => ({
      sourceId: idx.id >= 0 ? (r[idx.id] || "").trim() : "",
      time: idx.time >= 0 ? (r[idx.time] || "").trim() : "",
      from: idx.from >= 0 ? (r[idx.from] || "").trim() : "",
      to: idx.to >= 0 ? (r[idx.to] || "").trim() : "",
      text: (r[idx.text] || "").trim(),
    }))
    .filter((m) => m.text);
  msgs.forEach((m, i) => (m.id = "M-" + String(i + 1).padStart(width, "0")));
  if (!msgs.length) throw new Error("No rows with message text were found.");
  return { messages: msgs, idWidth: width, truncated };
}

// ---------- Search (BM25 with light stemming and a few synonyms) ----------

const STOP = new Set(
  "a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its me my no not of on or our she so that the their them then there they this to was we were what when where which who why will with would you your about after before any all also just than too very".split(" ")
);

const SYN = {
  late: ["delay", "slip"], delay: ["late", "slip", "behind"], delayed: ["delay", "late"], slip: ["delay"],
  overtime: ["saturday", "premium"], weekend: ["saturday"], weather: ["rain"], rain: ["rained"],
  workers: ["crew", "worker"], crew: ["workers"], pay: ["payment", "premium", "cost"], cost: ["price", "$"],
  approve: ["approved", "ahead"], approved: ["approve", "ahead"], money: ["cost", "pay", "$"],
  notice: ["notice", "8.3"], deadline: ["completion", "due"], finish: ["completion"],
  inspection: ["inspector", "reinspection"], failed: ["fail"], elevator: ["rails"], change: ["co-07", "revised"],
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function stem(t) {
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

export function tokenize(s) {
  return s
    .toLowerCase()
    .replace(/[’']s\b/g, "")
    .split(/[^a-z0-9$#.\-]+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter((t) => t && !STOP.has(t))
    .map(stem);
}

export class Index {
  constructor(messages) {
    this.messages = messages;
    this.byId = new Map(messages.map((m) => [m.id, m]));
    this.docs = messages.map((m) => tokenize(`${m.text} ${m.from} ${m.to}`));
    this.df = new Map();
    for (const d of this.docs) for (const t of new Set(d)) this.df.set(t, (this.df.get(t) || 0) + 1);
    this.avgLen = this.docs.reduce((s, d) => s + d.length, 0) / Math.max(1, this.docs.length);
    this.dates = messages.map((m) => parseDate(m.time));
  }

  search(query, k = 10) {
    const base = tokenize(query);
    const terms = new Map();
    for (const t of base) terms.set(t, 1);
    for (const t of base) for (const s of SYN[t] || []) if (!terms.has(stem(s))) terms.set(stem(s), 0.5);
    const when = parseQueryDate(query);
    const N = this.docs.length;
    const scores = this.docs.map((d, i) => {
      let score = 0;
      const tf = new Map();
      for (const t of d) tf.set(t, (tf.get(t) || 0) + 1);
      for (const [t, w] of terms) {
        const f = tf.get(t);
        if (!f) continue;
        const n = this.df.get(t) || 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        score += w * idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.length / this.avgLen))));
      }
      const dt = this.dates[i];
      if (when && dt) {
        if (when.month === dt.month && when.day === dt.day) score += 4;
        else if (when.month === dt.month && when.day == null) score *= 1.4;
      }
      return { i, score };
    });
    return scores
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .map((s) => ({ message: this.messages[s.i], score: s.score, pos: s.i }));
  }

  // Context for the model: top hits, plus the next message in the same
  // conversation for the strongest few (replies like "Received" need it).
  context(query, k = 16, max = 22) {
    const hits = this.search(query, k);
    const chosen = new Map(hits.map((h) => [h.pos, h.message]));
    for (const h of hits.slice(0, 6)) {
      const m = h.message;
      for (let j = h.pos + 1; j < Math.min(this.messages.length, h.pos + 8) && chosen.size < max; j++) {
        const n = this.messages[j];
        if ((n.from === m.to && n.to === m.from) || (m.to && n.to === m.to && n.from !== m.from)) {
          chosen.set(j, n);
          break;
        }
      }
    }
    for (const id of mentionedIds(query, this)) {
      const pos = this.messages.indexOf(this.byId.get(id));
      if (pos >= 0) chosen.set(pos, this.byId.get(id));
    }
    return [...chosen.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  }

  neighbours(id, n = 2) {
    const pos = this.messages.findIndex((m) => m.id === id);
    if (pos < 0) return [];
    return this.messages.slice(Math.max(0, pos - n), pos + n + 1);
  }
}

export function normaliseId(raw, width) {
  const m = /^m-?(\d{1,6})$/i.exec(raw.trim());
  if (!m) return null;
  return "M-" + String(parseInt(m[1], 10)).padStart(width, "0");
}

export function mentionedIds(text, index) {
  const width = index.messages.length ? index.messages[0].id.length - 2 : 4;
  const out = [];
  for (const m of text.matchAll(/\bM-?\d{1,6}\b/gi)) {
    const id = normaliseId(m[0], width);
    if (id) out.push(id);
  }
  return out;
}

function parseDate(s) {
  if (!s) return null;
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return { month: +m[2], day: +m[3] };
  m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s);
  if (m) return { month: +m[1], day: +m[2] };
  const d = new Date(s);
  return isNaN(d) ? null : { month: d.getMonth() + 1, day: d.getDate() };
}

function parseQueryDate(q) {
  const s = q.toLowerCase();
  for (let i = 0; i < 12; i++) {
    const name = MONTHS[i];
    const re = new RegExp(`\\b(${name}|${name.slice(0, 3)})\\.?\\s+(\\d{1,2})(st|nd|rd|th)?\\b`);
    const m = re.exec(s);
    if (m) return { month: i + 1, day: +m[2] };
  }
  const slash = /\b(\d{1,2})\/(\d{1,2})\b/.exec(s);
  if (slash) return { month: +slash[1], day: +slash[2] };
  for (let i = 0; i < 12; i++) if (new RegExp(`\\b${MONTHS[i]}\\b`).test(s)) return { month: i + 1, day: null };
  return null;
}
