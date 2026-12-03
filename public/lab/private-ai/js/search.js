// Hybrid search over a pack: a full scan of the int8 passage vectors (meaning)
// plus BM25 over passage text (exact names and terms), merged with
// reciprocal rank fusion. Every passage is scored on every query.

import { tokenize } from "./evidence.js";

export class Searcher {
  constructor(pack) {
    this.pack = pack;
    const n = pack.passages.length;
    this.postings = new Map();
    this.lens = new Uint16Array(n);
    let total = 0;
    for (let i = 0; i < n; i++) {
      const toks = tokenize(pack.passageSearchText(i));
      this.lens[i] = Math.min(65535, toks.length);
      total += toks.length;
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      for (const [t, f] of tf) {
        let p = this.postings.get(t);
        if (!p) this.postings.set(t, (p = []));
        p.push(i, f);
      }
    }
    this.avg = total / Math.max(1, n);
  }

  vector(q, k = 50) {
    const { vectors, dims } = this.pack;
    const n = this.pack.passages.length;
    const scores = new Float32Array(n);
    for (let i = 0, o = 0; i < n; i++, o += dims) {
      let s = 0;
      for (let d = 0; d < dims; d++) s += q[d] * vectors[o + d];
      scores[i] = s / 127;
    }
    return topK(scores, k);
  }

  lexical(query, k = 50) {
    const n = this.pack.passages.length;
    const scores = new Float32Array(n);
    for (const t of new Set(tokenize(query))) {
      const p = this.postings.get(t);
      if (!p) continue;
      const df = p.length / 2;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      for (let j = 0; j < p.length; j += 2) {
        const i = p[j];
        const f = p[j + 1];
        scores[i] += idf * ((f * 2.2) / (f + 1.2 * (0.25 + (0.75 * this.lens[i]) / this.avg)));
      }
    }
    return topK(scores, k);
  }

  // Returns [{i, score, sim}] best first. sim is the cosine similarity.
  hybrid(query, qvec, k = 20) {
    const v = this.vector(qvec, 60);
    const l = this.lexical(query, 60);
    const fused = new Map();
    v.forEach(([i, s], r) => fused.set(i, { i, score: 1 / (60 + r), sim: s }));
    l.forEach(([i], r) => {
      const e = fused.get(i) || { i, score: 0, sim: null };
      e.score += 1 / (60 + r);
      fused.set(i, e);
    });
    return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, k);
  }
}

function topK(scores, k) {
  const out = [];
  for (let i = 0; i < scores.length; i++) {
    const s = scores[i];
    if (s <= 0) continue;
    if (out.length < k) {
      out.push([i, s]);
      if (out.length === k) out.sort((a, b) => b[1] - a[1]);
    } else if (s > out[k - 1][1]) {
      let j = k - 1;
      while (j > 0 && out[j - 1][1] < s) j--;
      out.splice(j, 0, [i, s]);
      out.pop();
    }
  }
  return out.length < k ? out.sort((a, b) => b[1] - a[1]) : out;
}
