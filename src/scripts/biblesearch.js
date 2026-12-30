// Search and quote checking over the whole Bible, with no model.
// Plain JS so it can be tested in Node: `node tools/test-quotes.mjs`.
//
// - BM25 over every verse finds candidates.
// - Each candidate (and the verse on either side) is aligned word by word
//   against the quote with a longest-common-subsequence match.
// - Verdict: exact (every word, in order, contiguous), misquoted (most of the
//   words and most of the meaningful words line up) or not found.

const STOP = new Set(
  'a an and are as at be been but by for from has have he her his i if in into is it its me my no nor not of on or our out so than that the their them then there these they this those to up was we were what when where which who whom why will with would you your unto shall thee thy thou ye'.split(' ')
);
// Words that only shape a question ("what does the Bible say about…").
const ASK = new Set('bible scripture say says said about does did tell tells teach teaches mean verse verses talk email emails'.split(' '));
const SYN = { worry: ['anxious', 'anxiety'], worried: ['anxious'], anxiety: ['anxious'], afraid: ['fear'], scared: ['fear'], forgive: ['forgiven', 'forgave'], money: ['wealth', 'riches'], happy: ['joy', 'blessed'], sad: ['sorrow', 'grief'], angry: ['anger', 'wrath'], lonely: ['alone'] };
const QUESTION = /^(what|who|whom|where|when|why|how|does|do|did|is|are|can|should|which)\b/i;

export const words = (s) => (s.toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9']+/g) || []).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
const stem = (t) => {
  if (t.length > 5 && t.endsWith('ing')) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('ed')) return t.slice(0, -2);
  if (t.length > 4 && t.endsWith('es') && !t.endsWith('ses')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
};
const terms = (s) => words(s).filter((w) => !STOP.has(w)).map(stem);

export function isQuestion(s) {
  return /\?\s*$/.test(s) || QUESTION.test(s.trim());
}

export class Bible {
  constructor(data) {
    this.books = data.books;
    this.chapters = data.ch.map(([b, c, vs], i) => ({ i, b, c, vs }));
    this.verses = [];
    for (const ch of this.chapters) ch.vs.forEach((t, k) => { if (t) this.verses.push({ ch: ch.i, v: k + 1, t }); });
    this.docs = this.verses.map((v) => terms(v.t));
    this.df = new Map();
    for (const d of this.docs) for (const t of new Set(d)) this.df.set(t, (this.df.get(t) || 0) + 1);
    this.avg = this.docs.reduce((s, d) => s + d.length, 0) / this.docs.length;
  }

  ref(vi, vj = vi) {
    const a = this.verses[vi], b = this.verses[vj];
    const ch = this.chapters[a.ch];
    const name = `${this.books[ch.b]} ${ch.c}:${a.v}`;
    return vj > vi && b.ch === a.ch ? `${name}-${b.v}` : vj > vi ? `${name}–${this.chapters[b.ch].c}:${b.v}` : name;
  }

  search(q, k = 12) {
    const base = words(q).filter((w) => !STOP.has(w) && !ASK.has(w));
    const qs = [...new Set([...base, ...base.flatMap((w) => SYN[w] || [])].map(stem))];
    if (!qs.length) return [];
    const N = this.docs.length;
    const idf = qs.map((t) => { const n = this.df.get(t) || 0; return n ? Math.log(1 + (N - n + 0.5) / (n + 0.5)) : 0; });
    const out = [];
    for (let i = 0; i < N; i++) {
      const d = this.docs[i];
      let s = 0;
      for (let j = 0; j < qs.length; j++) {
        if (!idf[j]) continue;
        let f = 0;
        for (const t of d) if (t === qs[j]) f++;
        if (f) s += idf[j] * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.length / this.avg))));
      }
      if (s > 0) out.push({ vi: i, score: s });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, k);
  }

  // Align a quote against verses vi..vj; returns coverage and which words matched.
  align(quote, vi, vj) {
    const q = words(quote);
    const text = this.verses.slice(vi, vj + 1).map((v) => v.t).join(' ');
    const w = words(text);
    const n = q.length, m = w.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      L[i][j] = q[i] === w[j] || stem(q[i]) === stem(w[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const qHit = new Array(n).fill(false), wHit = new Array(m).fill(false);
    for (let i = 0, j = 0; i < n && j < m;) {
      if ((q[i] === w[j] || stem(q[i]) === stem(w[j])) && L[i][j] === L[i + 1][j + 1] + 1) { qHit[i] = wHit[j] = true; i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
    }
    const content = q.map((x, i) => [x, i]).filter(([x]) => !STOP.has(x));
    const contentCov = content.length ? content.filter(([, i]) => qHit[i]).length / content.length : 0;
    const qn = q.join(' '), wn = ` ${w.join(' ')} `;
    const first = wHit.indexOf(true), last = wHit.lastIndexOf(true);
    const span = first < 0 ? Infinity : last - first + 1;
    return { vi, vj, text, cov: L[0][0] / Math.max(1, n), contentCov, matched: L[0][0], span, exact: n > 0 && wn.includes(` ${qn} `), qHit, wHit, q };
  }

  checkQuote(quote) {
    const cands = this.search(quote, 40);
    let best = null;
    const score = (r) => r.cov * 0.5 + r.contentCov * 0.5 - (r.span > r.q.length * 2 + 2 ? 0.3 : 0);
    const better = (a, b) => !b || (a.exact && !b.exact) || (a.exact === b.exact && (score(a) > score(b) + 1e-9 || (Math.abs(score(a) - score(b)) < 1e-9 && a.vj - a.vi < b.vj - b.vi)));
    for (const { vi } of cands) {
      for (const [a, b] of [[vi, vi], [vi - 1, vi], [vi, vi + 1], [vi - 1, vi + 1]]) {
        if (a < 0 || b >= this.verses.length || this.verses[a].ch !== this.verses[b].ch) continue;
        const r = this.align(quote, a, b);
        if (better(r, best)) best = r;
      }
    }
    if (!best) return { verdict: 'none', best: null, others: cands.slice(0, 3) };
    const verdict = best.exact ? 'exact' : best.cov >= 0.6 && best.contentCov >= 0.6 && best.matched >= 3 && best.span <= best.q.length * 2 + 2 ? 'close' : 'none';
    return { verdict, best, others: cands.filter((c) => c.vi < best.vi || c.vi > best.vj).slice(0, 3) };
  }
}

// ---------- Enron email, in the same shape ----------
// Each month is a "book" and each email a "chapter" whose "verses" are its
// sentences, so the same search, alignment and wall layout work unchanged.

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDay = (d) => { const [y, m, day] = d.split('-'); return `${MON[+m - 1]} ${+day}, ${y}`; };

export function sentences(body) {
  return body.replace(/\r/g, '').split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p && !/^(-+\s*)?(original message|forwarded by)/i.test(p))
    .flatMap((p) => p.split(/(?<=[.!?])\s+(?=["“(A-Z0-9])/))
    .map((t) => t.trim())
    .filter((t) => t.length > 1);
}

export class Mail extends Bible {
  constructor(docs) {
    const sorted = docs.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
    const months = [...new Set(sorted.map((e) => e.date.slice(0, 7)))].sort();
    const books = months.map((m) => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`);
    const count = new Map();
    const ch = sorted.map((e) => {
      const b = months.indexOf(e.date.slice(0, 7));
      count.set(b, (count.get(b) || 0) + 1);
      const units = sentences(`${e.subject ? e.subject + '.' : ''}\n\n${e.body}`);
      return [b, count.get(b), units.length ? units : [e.subject || '(no text)']];
    });
    super({ books, ch });
    this.emails = sorted;
    this.months = months;
  }

  ref(vi) {
    const e = this.emails[this.verses[vi].ch];
    return `${e.id}, ${fmtDay(e.date)}, from ${e.from}`;
  }

  short(vi) { return this.emails[this.verses[vi].ch].id; }
}
