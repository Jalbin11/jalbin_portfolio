// Builds the Enron pack from the public Enron email corpus (as released by
// FERC in 2003; Parquet copy at huggingface.co/datasets/corbt/enron-emails).
//
//   node build-enron.mjs <dir with part0..2.parquet> <out dir>
//
// Keeps business email from June 2000 to January 2002 that touches the
// California trading strategies, the LJM / Raptor partnerships and the
// collapse, plus a sample of ordinary business mail so the incidents have to
// be found. Personal messages are filtered out and obvious identifiers
// (phone numbers, SSN-like numbers, card-like numbers) are masked.

import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const [, , inDir, outDir] = process.argv;
if (!inDir || !outDir) throw new Error("usage: node build-enron.mjs <in dir> <out dir>");

// Specific terms score 3, general ones 1. An email is "on topic" at 3 or more.
const STRONG = /death ?star|fat ?boy|ricochet|get shorty|megawatt laundering|load shift|inc-?ing (load|the load)|non-?firm export|\bljm\b|ljm2|\braptors?\b|chewco|whitewing|\bcondor\b|\bjedi\b|fastow|kopper|watkins|related.party transaction|special purpose entit|restatement|chapter 11|\$1\.2 billion|shareholders' equity/gi;
const WEAK = /california (iso|power|market|crisis|refunds?)|cal ?iso|price cap|ferc (order|investigation|refunds?)|refunds? to california|rolling blackouts?|stage (2|3) (emergency|alert)|dynegy|merger agreement|credit (rating|downgrade)|downgrade|bankrupt|sec (inquiry|investigation)|andersen|write-?down|skilling|lay ?offs?|401\(?k\)?/gi;

function score(text) {
  const s = new Set((text.match(STRONG) || []).map((x) => x.toLowerCase()));
  const w = new Set((text.match(WEAK) || []).map((x) => x.toLowerCase()));
  return s.size * 3 + w.size;
}

const BULK = /newsletter|e-?reports|headlines|daily (edition|report|update|views)|news ?live|enron mentions|energy issues|rigzone|industry news|power report|odds|picks|synchronization log|subscribe|unsubscribe|webcast|press release|clips?\b|news digest|weekly report|survey/i;

const PERSONAL = /divorce|pregnan|my (wife|husband|son|daughter|mom|dad|mother|father)\b|doctor|hospital|surgery|diagnos|funeral|password|\bssn\b|social security number|dating|girlfriend|boyfriend|wedding|baby shower|sexy|love you/i;

const START = Date.parse("2000-06-01");
const END = Date.parse("2002-02-01");

function clean(body) {
  let b = body.replace(/\r/g, "");
  // Cut quoted replies; keep forwarded memos, which often carry the substance.
  const cut = b.search(/\n\s*-+\s*Original Message\s*-+|\n>|\nFrom:\s.*\n(Sent|To):/i);
  if (cut > 0) b = b.slice(0, cut);
  // Drop Lotus Notes routing lines (address lists, "Forwarded by", timestamps).
  b = b
    .split("\n")
    .filter((line) => {
      const l = line.trim();
      if (/^-+ ?Forwarded by .*-+$/i.test(l)) return false;
      if (/^(to|cc|bcc|sent by):/i.test(l)) return false;
      if ((l.match(/@/g) || []).length >= 2) return false;
      if (/@(ect|enron|ees|enron_development|enron communications)\b/i.test(l) && l.length < 120) return false;
      if (/^\d{1,2}\/\d{1,2}\/\d{2,4} \d{1,2}:\d{2}( ?[AP]M)?$/i.test(l)) return false;
      return true;
    })
    .join("\n");
  b = b
    .replace(/=\n/g, "")
    .replace(/=20/g, " ")
    .replace(/=09/g, " ")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[number removed]")
    .replace(/\b(?:\d[ -]?){13,16}\b/g, "[number removed]")
    .replace(/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g, "[phone removed]")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return b.length > 2500 ? b.slice(0, 2500) + " […]" : b;
}

function nameOf(addr) {
  if (!addr) return "";
  const m = /^([a-z.'-]+)@enron\.com$/i.exec(addr.trim());
  if (m && m[1].includes(".")) return m[1].split(".").filter(Boolean).map(cap).join(" ");
  return addr.trim();
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

let seed = 2001;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const seen = new Set();
const topical = [];
const background = [];
let total = 0;

for (let i = 0; i < 3; i++) {
  const file = await asyncBufferFromFile(join(inDir, `part${i}.parquet`));
  const rows = await parquetReadObjects({ file, compressors, columns: ["subject", "from", "to", "date", "body"] });
  for (const r of rows) {
    total++;
    const t = Date.parse(r.date);
    if (!(t >= START && t < END)) continue;
    const body = clean(r.body || "");
    if (body.length < 120) continue;
    const subject = (r.subject || "").trim();
    const text = `${subject}\n${body}`;
    if (PERSONAL.test(text) || BULK.test(subject) || /unsubscribe|to be removed from/i.test(body)) continue;
    if (!/@enron\.com$/i.test((r.from || "").trim())) continue;
    if ((r.to || []).filter(Boolean).length > 25) continue;
    const key = createHash("sha1").update(`${r.from}|${subject}|${body.slice(0, 400)}`).digest("hex");
    if (seen.has(key)) continue;
    seen.add(key);
    const sc = score(text);
    const doc = {
      date: new Date(t).toISOString().slice(0, 10),
      from: nameOf(r.from),
      to: (r.to || []).filter(Boolean).slice(0, 3).map(nameOf),
      toMore: Math.max(0, (r.to || []).filter(Boolean).length - 3),
      subject,
      body,
      score: sc,
    };
    if (sc >= 3) topical.push(doc);
    else if (rand() < 0.02) background.push(doc);
  }
  console.error(`part${i}: ${rows.length} rows, topical so far ${topical.length}, background ${background.length}`);
}

// Prefer emails that hit more topics and say more; cap the pack size.
topical.sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));
const keepTopical = topical.slice(0, 3000);
const keepBackground = background.slice(0, 1500);
const docs = [...keepTopical, ...keepBackground].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
docs.forEach((d, i) => (d.id = "E-" + String(i + 1).padStart(5, "0")));

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "docs.json"),
  JSON.stringify({
    pack: "enron",
    title: "Enron email, June 2000 to January 2002",
    source: "Enron email corpus released by FERC (2003), via huggingface.co/datasets/corbt/enron-emails",
    count: docs.length,
    docs: docs.map(({ id, date, from, to, toMore, subject, body }) => ({ id, date, from, to, toMore, subject, body })),
  })
);
console.error(`scanned ${total}, unique in window ${seen.size}, kept ${docs.length} (${keepTopical.length} topical, ${keepBackground.length} background)`);
