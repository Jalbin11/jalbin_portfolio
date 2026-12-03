// Finds citations in model output and checks each one against the pack.
//   found    exists, was among the sources the model was given, and the
//            sentence shares words with it
//   weak     exists and was given, but the sentence has little in common with it
//   outside  exists, but wasn't among the sources the model was given
//   missing  doesn't exist (unknown ID, made-up book, verse out of range); struck through
// Output is rendered as DOM nodes, never as HTML, so model text can't inject markup.

import { tokenize } from "./evidence.js";

export const WEAK_BELOW = 0.25;

export function parseCitations(text, pack) {
  const parts = [];
  const re = new RegExp(pack.citeRegex.source, "g");
  let last = 0;
  for (const m of text.matchAll(re)) {
    const r = pack.normalize(m);
    if (!r) continue;
    const c = typeof r === "string" ? { id: r, bad: !pack.exists(r) } : r;
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ cite: c, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  // Tidy brackets and separators around citations, which become chips.
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    if (!("text" in p)) continue;
    const prevCite = parts[k - 1]?.cite;
    const nextCite = parts[k + 1]?.cite;
    if (prevCite && nextCite && /^\s*[,;]?\s*(and\s*)?$/.test(p.text.replace(/[\][()]/g, ""))) {
      p.text = " ";
      continue;
    }
    if (nextCite) p.text = p.text.replace(/[[(]\s*$/, "");
    if (prevCite) p.text = p.text.replace(/^\s*[\])]/, "");
  }
  return parts;
}

function lastSentence(t) {
  const parts = t.split(/[.!?]\s+|\n+/);
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].trim()) return parts[i];
  return "";
}

function support(sentence, sourceText) {
  const s = new Set(tokenize(sentence).filter((t) => !/^\d+$/.test(t)));
  if (s.size < 3) return 1;
  const m = new Set(tokenize(sourceText));
  let hit = 0;
  for (const t of s) if (m.has(t)) hit++;
  return hit / Math.min(s.size, 8);
}

// allowed: list of IDs the model was given (null = don't check, e.g. search mode)
export function checkCitations(text, pack, allowed) {
  const out = new Map();
  const rank = { found: 0, weak: 1, outside: 2, missing: 3 };
  let sentence = "";
  for (const p of parseCitations(text, pack)) {
    if (p.text != null) {
      sentence = lastSentence(sentence + p.text);
      continue;
    }
    const { id, bad } = p.cite;
    let status;
    if (bad) status = "missing";
    else if (allowed && !covered(pack, allowed, id)) status = "outside";
    else if (allowed && support(sentence, pack.sourceText(id)) < WEAK_BELOW) status = "weak";
    else status = "found";
    const prev = out.get(id);
    if (!prev || rank[status] < rank[prev]) out.set(id, status);
  }
  return out;
}

function covered(pack, allowed, id) {
  if (pack.name !== "bible") return allowed.includes(id);
  const r = pack.parseRef(id);
  if (!r) return false;
  return allowed.some((a) => {
    const s = pack.parseRef(a);
    return s && r.span[0] <= s.span[1] && s.span[0] <= r.span[1];
  });
}

export function renderWithCitations(container, text, pack, statuses, onOpen) {
  container.textContent = "";
  for (const p of parseCitations(text, pack)) {
    if (p.text != null) container.append(p.text);
    else container.append(citeChip(p.cite.id, statuses.get(p.cite.id) || "missing", onOpen));
  }
}

const TITLES = {
  found: "Open this source",
  weak: "This source exists, but the sentence has little in common with it. Open it and check.",
  outside: "This source exists, but the model wasn't given it. Open it and check.",
};

export function citeChip(id, status, onOpen) {
  if (status === "missing") {
    const s = document.createElement("s");
    s.className = "cite cite-missing";
    s.textContent = id;
    s.title = "No such source exists in this set";
    return s;
  }
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cite" + (status === "found" ? "" : " cite-" + status);
  b.textContent = id;
  b.title = TITLES[status];
  b.addEventListener("click", () => onOpen(id));
  return b;
}

export function tally(statuses) {
  const c = { found: 0, weak: 0, outside: 0, missing: 0 };
  for (const s of statuses.values()) c[s]++;
  return c;
}
