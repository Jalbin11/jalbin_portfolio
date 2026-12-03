// Finds message-ID citations in an answer and checks each one.
//   found    the ID exists, the model was shown it, and the sentence shares
//            enough words with the message to plausibly come from it
//   weak     the ID exists and was shown, but the sentence shares little with it
//   outside  the ID exists, but it wasn't among the messages the model saw
//   missing  no message has this ID; rendered struck through
// Answers are rendered as DOM nodes, never as HTML, so model output can't inject markup.

import { normaliseId, tokenize } from "./evidence.js";

const GROUP = /\[\s*(M-?\d{1,6}(?:\s*[,;]\s*M-?\d{1,6})*)\s*\]|\(\s*(M-?\d{1,6}(?:\s*[,;]\s*M-?\d{1,6})*)\s*\)|\b(M-?\d{1,6})\b/gi;

export function splitCitations(text, width) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(GROUP)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    const inner = m[1] || m[2] || m[3];
    const ids = inner.split(/[,;]/).map((s) => normaliseId(s, width)).filter(Boolean);
    parts.push({ cites: ids, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

function idWidth(index) {
  return index.messages.length ? index.messages[0].id.length - 2 : 4;
}

// Word overlap between a sentence and a message, ignoring stopwords.
// Deliberately simple: it catches citations that point at an unrelated
// message, not subtle misreadings.
function support(sentence, message) {
  const s = new Set(tokenize(sentence).filter((t) => !/^m-?\d+$/.test(t)));
  if (s.size < 3) return 1;
  const m = new Set(tokenize(`${message.text} ${message.from} ${message.to} ${message.time}`));
  let hit = 0;
  for (const t of s) if (m.has(t)) hit++;
  return hit / Math.min(s.size, 8);
}

export const WEAK_BELOW = 0.25;

// The sentence a citation belongs to: the last non-empty sentence before it.
// Handles both "late [M-0008]." and "late. [M-0008]".
function lastSentence(t) {
  const parts = t.split(/[.!?]\s+|\n+/);
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].trim()) return parts[i];
  return "";
}

// Returns Map(id -> status). Pass shownIds = null when there is no model
// (keyword mode), where every real ID counts as found.
export function checkCitations(text, index, shownIds) {
  const width = idWidth(index);
  const shown = shownIds ? new Set(shownIds) : null;
  const out = new Map();
  const rank = { found: 0, weak: 1, outside: 2, missing: 3 };
  let sentence = "";
  for (const p of splitCitations(text, width)) {
    if (p.text != null) {
      sentence = lastSentence(sentence + p.text);
      continue;
    }
    for (const id of p.cites) {
      let status;
      if (!index.byId.has(id)) status = "missing";
      else if (shown && !shown.has(id)) status = "outside";
      else if (shown && support(sentence, index.byId.get(id)) < WEAK_BELOW) status = "weak";
      else status = "found";
      const prev = out.get(id);
      if (!prev || rank[status] < rank[prev]) out.set(id, status);
    }
  }
  return out;
}

export function renderAnswer(container, text, index, statuses, onOpen) {
  container.textContent = "";
  for (const p of splitCitations(text, idWidth(index))) {
    if (p.text != null) {
      container.append(p.text);
      continue;
    }
    p.cites.forEach((id, i) => {
      if (i > 0) container.append(" ");
      container.append(citeChip(id, statuses.get(id) || "missing", onOpen));
    });
  }
}

const TITLES = {
  found: "Open this message",
  weak: "This message exists, but the sentence has little in common with it. Open it and check.",
  outside: "This message exists, but the model wasn't shown it. Open it and check.",
};

export function citeChip(id, status, onOpen) {
  if (status === "missing") {
    const s = document.createElement("s");
    s.className = "cite cite-missing";
    s.textContent = id;
    s.title = "No message with this ID exists in the evidence set";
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
