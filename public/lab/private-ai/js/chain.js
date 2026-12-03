// Append-only log where each entry stores the SHA-256 of the previous one.
// hash = SHA-256(canonical JSON of {index, time, kind, data, prev})
// Changing any stored field changes that entry's hash, which no longer
// matches what was recorded, and every later entry points at the old hash.

import { sha256Hex } from "./sha256.js";

export const GENESIS = "0".repeat(64);

export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}

function sealed(e) {
  return canonical({ index: e.index, time: e.time, kind: e.kind, data: e.data, prev: e.prev });
}

export class Chain {
  constructor() {
    this.entries = [];
    // The head hash as of the last append. In a real system this would be
    // written somewhere the log's keeper can't edit (an email, a timestamp
    // service, a printout). Here it sits outside the editable entries.
    this.anchoredHead = GENESIS;
  }

  async append(kind, data) {
    const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    const e = { index: this.entries.length, time: new Date().toISOString(), kind, data, prev };
    e.hash = await sha256Hex(sealed(e));
    e.original = structuredCloneSafe(data);
    e.originalHash = e.hash;
    this.entries.push(e);
    this.anchoredHead = e.hash;
    return e;
  }

  // Recompute the stored hash for one entry, the way someone covering an edit would.
  async reseal(i) {
    const e = this.entries[i];
    e.hash = await sha256Hex(sealed(e));
  }

  restore(i) {
    const e = this.entries[i];
    e.data = structuredCloneSafe(e.original);
    e.hash = e.originalHash;
  }

  async verify() {
    const results = [];
    let firstBreak = -1;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const expectedPrev = i === 0 ? GENESIS : this.entries[i - 1].hash;
      const recomputed = await sha256Hex(sealed(e));
      const contentOk = recomputed === e.hash;
      const linkOk = e.prev === expectedPrev;
      if ((!contentOk || !linkOk) && firstBreak < 0) firstBreak = i;
      results.push({ index: i, contentOk, linkOk, recomputed, afterBreak: firstBreak >= 0 && firstBreak < i });
    }
    const head = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    return { results, firstBreak, head, headMatchesAnchor: head === this.anchoredHead };
  }

  toJSON() {
    return {
      format: "private-ai-demo log v1",
      hash: "SHA-256 over canonical JSON of {index,time,kind,data,prev}",
      anchoredHead: this.anchoredHead,
      entries: this.entries.map(({ index, time, kind, data, prev, hash }) => ({ index, time, kind, data, prev, hash })),
    };
  }
}

function structuredCloneSafe(v) {
  return JSON.parse(JSON.stringify(v));
}
