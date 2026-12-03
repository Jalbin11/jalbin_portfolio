// The hero: the whole Bible as a skyline, one column per book, one block per
// chapter. Everything runs in the visitor's tab with no model and no server:
// quote checking (exact, misquoted or not in the Bible) and keyword search over
// 31,098 verses, a SHA-256 per chapter, and a hash-chained log of every check.
// "Change one word" edits a verse so you can watch the log catch it.

import { Bible, isQuestion, words } from './biblesearch.js';

type Entry = { i: number; label: string; chs: number[]; prev: string; hash: string };
type Cite = { vi: number; vj: number; role: 'best' | 'hit' };

const DEFAULT_Q = 'Money is the root of all evil';
const AMBER = [255, 194, 14];
const RED = [255, 107, 87];
const GREEN = [76, 201, 143];
const ABBR = 'Gen Exo Lev Num Deu Jos Jdg Rut 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro Ecc Sng Isa Jer Lam Eze Dan Hos Joe Amo Oba Jon Mic Nah Hab Zep Hag Zec Mal Mat Mar Luk Joh Act Rom 1Co 2Co Gal Eph Phi Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jam 1Pe 2Pe 1Jo 2Jo 3Jo Jud Rev'.split(' ');

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function initWall() {
  const zone = $('#wallzone');
  const canvas = $<HTMLCanvasElement>('#wall');
  const wires = $<SVGSVGElement>('#wires');
  const box = $('#console');
  const form = $<HTMLFormElement>('#ask');
  const input = $<HTMLInputElement>('#askIn');
  const verdictEl = $('#verdict');
  const hitsEl = $('#hits');
  const chainEl = $('#chain');
  const tamperBtn = $<HTMLButtonElement>('#tamper');
  const statusEl = $('#wallStatus');
  const tip = $('#walltip');
  const ctx = canvas.getContext('2d')!;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const data = await fetch('/data/bible-web.json').then((r) => r.json());
  const bible = new Bible(data);
  const CH = bible.chapters;
  const NB = bible.books.length;
  const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const chText = (i: number) => JSON.stringify([bible.books[CH[i].b], CH[i].c, CH[i].vs]);

  // ---------- fingerprints ----------
  const recorded = await Promise.all(CH.map((_: unknown, i: number) => sha(chText(i))));
  const current = recorded.slice();
  const original = new Map<number, string>();
  const fingerprint = await sha(recorded.join(''));
  $('#fp').textContent = fingerprint.slice(0, 12);
  const chName = (i: number) => `${bible.books[CH[i].b]} ${CH[i].c}`;

  const chain: Entry[] = [];
  const append = async (label: string, payload: unknown, chs: number[]) => {
    const prev = chain.length ? chain[chain.length - 1].hash : '0'.repeat(64);
    const hash = await sha(JSON.stringify({ i: chain.length, payload, prev }));
    chain.push({ i: chain.length, label, chs, prev, hash });
  };
  await append(`${bible.verses.length.toLocaleString()} verses`, { fingerprint }, []);
  const changed = () => CH.filter((_: unknown, i: number) => current[i] !== recorded[i]).map((c: { i: number }) => c.i);

  const renderChain = () => {
    const bad = new Set(changed());
    chainEl.innerHTML = chain.slice(-4).map((e) => {
      const hit = e.i === 0 ? [...bad] : e.chs.filter((c) => bad.has(c));
      const ok = hit.length === 0;
      const why = ok ? '✓ matches' : e.i === 0 ? `✕ ${chName(hit[0])} changed` : `✕ relied on ${chName(hit[0])}`;
      return `<li class="blk${ok ? '' : ' broken'}"><b>#${e.i}</b><span>${esc(e.label)}</span><code>${e.hash.slice(0, 8)}</code><small>prev ${e.prev.slice(0, 8)}</small><em>${why}</em></li>`;
    }).join('');
  };

  // ---------- layout: one column per book, one block per chapter ----------
  const firstCh = new Int32Array(NB), nCh = new Int32Array(NB);
  CH.forEach((c: { b: number }, i: number) => { if (!nCh[c.b]) firstCh[c.b] = i; nCh[c.b]++; });
  const maxCh = Math.max(...nCh);
  let W = 0, H = 0, dpr = 1, side = true;
  let R = { x: 0, y: 0, w: 0, h: 0 };
  let colW = 12, cellH = 3, base = 0, labels = true;
  const headH = 18;

  const layout = () => {
    const zr = zone.getBoundingClientRect();
    const cr = box.getBoundingClientRect();
    W = zr.width; H = zr.height;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    wires.setAttribute('viewBox', `0 0 ${W} ${H}`);
    side = cr.left - zr.left > W * 0.4;
    const left = side && innerWidth >= 1360 ? 104 : side ? 24 : 14;
    R = side ? { x: left, y: 20, w: cr.left - zr.left - left - 40, h: Math.min(H - 40, 620) } : { x: 14, y: 10, w: W - 28, h: cr.top - zr.top - 24 };
    if (side) R.y = Math.max(20, (H - R.h) / 2);
    colW = R.w / NB;
    labels = colW >= 10;
    const labelH = labels ? 30 : 6;
    base = R.y + R.h - labelH;
    cellH = Math.max(1.2, (base - R.y - headH) / maxCh);
  };
  const cellRect = (i: number) => {
    const c = CH[i];
    const k = i - firstCh[c.b];
    const gap = colW > 7 ? 2.5 : 1;
    return { x: R.x + c.b * colW + gap / 2, y: base - (k + 1) * cellH, w: colW - gap, h: Math.max(1, cellH - (cellH > 3 ? 0.8 : 0.3)) };
  };

  // ---------- state ----------
  const glow = new Float32Array(CH.length);
  const target = new Float32Array(CH.length);
  let cites: Cite[] = [];
  let citedCh = new Set<number>();
  let hover = -1;
  let scanT = 1, scanStart = 0;
  const SCAN_MS = reduce ? 0 : 1200;
  const glitchUntil = new Map<number, number>();
  let raf = 0;

  const draw = (now: number) => {
    raf = 0;
    let busy = false;
    if (scanT < 1) {
      scanT = Math.min(1, (now - scanStart) / SCAN_MS);
      busy = scanT < 1;
      if (!busy) placeWires(true);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';

    // testament labels
    ctx.fillStyle = 'rgba(238,240,236,.45)';
    ctx.fillText('OLD TESTAMENT · 39 BOOKS', R.x, R.y + 4);
    ctx.fillText('NEW TESTAMENT · 27', R.x + 39 * colW, R.y + 4);
    ctx.fillStyle = 'rgba(238,240,236,.12)';
    ctx.fillRect(R.x + 39 * colW - 1, R.y + 12, 1, base - R.y - 12);

    const scanX = R.x + scanT * (R.w + 40) - 20;
    const bad = new Set(changed());
    for (let i = 0; i < CH.length; i++) {
      const r = cellRect(i);
      const passed = r.x < scanX;
      const g = passed ? (glow[i] += (target[i] - glow[i]) * 0.3) : glow[i];
      if (Math.abs(target[i] - glow[i]) > 0.01) busy = true;
      const isCited = citedCh.has(i) && passed;
      const gu = glitchUntil.get(i);
      const glitch = gu !== undefined && now < gu;
      if (glitch) busy = true;
      let fill: string;
      if (bad.has(i)) fill = `rgba(${RED},${glitch && Math.random() < 0.5 ? 0.3 : 0.95})`;
      else if (isCited || i === hover) fill = i === hover && !isCited ? 'rgba(255,255,255,.75)' : '#ffffff';
      else if (g > 0.02) fill = `rgba(${AMBER},${0.25 + 0.75 * g})`;
      else fill = 'rgba(238,240,236,.16)';
      ctx.fillStyle = fill;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (isCited) {
        ctx.strokeStyle = `rgba(${bad.has(i) ? RED : AMBER},.95)`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
      }
    }
    if (labels) {
      ctx.save();
      ctx.fillStyle = 'rgba(238,240,236,.42)';
      ctx.font = '9px "IBM Plex Mono", ui-monospace, monospace';
      for (let b = 0; b < NB; b++) {
        ctx.save();
        ctx.translate(R.x + b * colW + colW / 2 + 3, base + 5);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'right';
        ctx.fillText(ABBR[b], 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }
    if (scanT < 1) {
      const grad = ctx.createLinearGradient(scanX - 70, 0, scanX + 4, 0);
      grad.addColorStop(0, 'rgba(255,194,14,0)');
      grad.addColorStop(1, 'rgba(255,194,14,.2)');
      ctx.fillStyle = grad;
      ctx.fillRect(scanX - 70, R.y + 12, 74, base - R.y - 12);
      ctx.fillStyle = 'rgba(255,194,14,.9)';
      ctx.fillRect(scanX, R.y + 12, 1.5, base - R.y - 12);
    }
    if (busy) kick();
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

  // ---------- wires ----------
  const placeWires = (animate: boolean) => {
    const zr = zone.getBoundingClientRect();
    const bad = new Set(changed());
    const out: string[] = [];
    hitsEl.querySelectorAll<HTMLElement>('li[data-ch]').forEach((li) => {
      const i = +li.dataset.ch!;
      const r = cellRect(i);
      const chip = li.querySelector('.cchip')!.getBoundingClientRect();
      const x2 = chip.left - zr.left - 4, y2 = chip.top - zr.top + chip.height / 2;
      const x1 = r.x + r.w + 2, y1 = r.y + r.h / 2;
      const d = side
        ? `M${x1},${y1} C${x1 + (x2 - x1) * 0.55},${y1} ${x2 - (x2 - x1) * 0.45},${y2} ${x2},${y2}`
        : `M${r.x + r.w / 2},${r.y} C${r.x + r.w / 2},${y1 + (y2 - y1) * 0.5} ${x2 - 30},${y2} ${x2},${y2}`;
      const cls = bad.has(i) ? ' bad' : li.classList.contains('miss') ? ' dim' : '';
      out.push(`<path class="wire${cls}${i === hover ? ' hot' : ''}" d="${d}"/><circle class="wdot${cls}" cx="${x2}" cy="${y2}" r="2.5"/>`);
    });
    wires.innerHTML = out.join('');
    if (animate && !reduce) wires.querySelectorAll<SVGPathElement>('path').forEach((p, k) => {
      const len = p.getTotalLength();
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.getBoundingClientRect();
      p.style.transition = `stroke-dashoffset .8s cubic-bezier(.2,.7,.2,1) ${k * 0.08}s`;
      p.style.strokeDashoffset = '0';
    });
  };

  // ---------- rendering results ----------
  const shortRef = (vi: number, vj = vi) => bible.ref(vi, vj).replace(/^(\d )?(\w{3})\w*/, (_m: string, n: string | undefined, b: string) => `${n || ''}${b}`);
  const verseText = (vi: number, vj: number) => bible.verses.slice(vi, vj + 1).map((v: { t: string }) => v.t).join(' ');

  // Highlight the verse words that matched the quote; show the words the quote left out.
  // Up to three words just before the match count as left out too ("the love of"
  // in "the love of money"), unless a sentence ends in between.
  const markVerse = (text: string, wHit: boolean[]) => {
    const toks = text.split(/(\s+)/);
    const idx: number[] = [];
    let k = 0;
    for (const tok of toks) { idx.push(k); if (tok.trim()) k += words(tok).length; }
    const first = wHit.indexOf(true), last = wHit.lastIndexOf(true);
    let lead = first;
    for (let t = toks.findIndex((_, j) => idx[j] === first && toks[j].trim()) - 1; t >= 0 && first - lead < 3; t--) {
      if (!toks[t].trim()) continue;
      if (/[.;:!?]["'”’]?$/.test(toks[t])) break;
      lead = idx[t];
    }
    return toks.map((tok, j) => {
      if (!tok.trim()) return tok;
      const n = words(tok).length;
      if (!n) return esc(tok);
      const w = idx[j];
      return wHit[w] ? `<b>${esc(tok)}</b>` : (w > first && w < last) || (w >= lead && w < first) ? `<ins>${esc(tok)}</ins>` : esc(tok);
    }).join('');
  };
  const markQuote = (q: string, qHit: boolean[]) => {
    let k = 0;
    return q.split(/(\s+)/).map((tok) => {
      if (!tok.trim()) return tok;
      const n = words(tok).length;
      if (!n) return esc(tok);
      const hit = qHit[k];
      k += n;
      return hit ? esc(tok) : `<del>${esc(tok)}</del>`;
    }).join('');
  };
  const markTerms = (text: string, q: string) => {
    const t = new Set(words(q).filter((w) => w.length > 3));
    return text.split(/(\s+)/).map((tok) => (words(tok).some((w) => t.has(w)) ? `<b>${esc(tok)}</b>` : esc(tok))).join('');
  };

  const editedNote = (vi: number) => {
    const ch = bible.verses[vi].ch;
    const key = vi;
    return original.has(key) ? `<span class="was">Logged as: “${esc(original.get(key)!)}”</span>` : '';
  };

  let lastQ = '';
  let lastMode: 'quote' | 'search' = 'quote';
  let lastResult: any = null;

  const render = () => {
    const bad = new Set(changed());
    const li = (vi: number, vj: number, body: string, cls = '') => {
      const ch = bible.verses[vi].ch;
      return `<li data-ch="${ch}" class="${cls}${bad.has(ch) ? ' bad' : ''}"><span class="cchip">${esc(shortRef(vi, vj))}</span><div><p>${body}</p>${editedNote(vi)}</div></li>`;
    };
    if (lastMode === 'search') {
      const hits = lastResult as { vi: number }[];
      verdictEl.className = 'verdict info';
      verdictEl.innerHTML = hits.length ? `<b>Keyword search</b> Top ${Math.min(4, hits.length)} of ${bible.verses.length.toLocaleString()} verses. No model wrote this; it's the raw evidence a model would cite.` : '<b>Nothing matched</b> Try a quote, or words like worry, forgive or love.';
      hitsEl.innerHTML = hits.slice(0, 4).map((h) => li(h.vi, h.vi, `“${markTerms(bible.verses[h.vi].t, lastQ)}”`)).join('');
      return;
    }
    const r = lastResult;
    const b = r.best;
    if (r.verdict === 'exact') {
      verdictEl.className = 'verdict ok';
      verdictEl.innerHTML = `<b>✓ In the Bible, word for word</b> ${esc(bible.ref(b.vi, b.vj))}, World English Bible.`;
    } else if (r.verdict === 'close') {
      verdictEl.className = 'verdict warn';
      verdictEl.innerHTML = `<b>≈ Misquoted</b> Close to ${esc(bible.ref(b.vi, b.vj))}, but the wording differs. <span class="q">“${markQuote(lastQ, b.qHit)}”</span>`;
    } else {
      verdictEl.className = 'verdict bad';
      verdictEl.innerHTML = `<b>✕ Not in the Bible</b> No verse says this. The closest verses are below, so you can see what was searched.`;
    }
    const rows: string[] = [];
    if (b && r.verdict !== 'none') rows.push(li(b.vi, b.vj, `“${markVerse(verseText(b.vi, b.vj), b.wHit)}”`, 'best'));
    const others = r.verdict === 'none' ? bible.search(lastQ, 3) : r.others;
    for (const o of others.slice(0, r.verdict === 'none' ? 3 : 2)) rows.push(li(o.vi, o.vi, `“${markTerms(bible.verses[o.vi].t, lastQ)}”`, 'miss'));
    hitsEl.innerHTML = rows.join('');
  };

  const run = async (q: string) => {
    q = q.trim();
    if (!q) return;
    lastQ = q;
    target.fill(0);
    glow.fill(0);
    let refs: number[] = [];
    if (isQuestion(q)) {
      lastMode = 'search';
      const hits = bible.search(q, 40);
      lastResult = hits;
      const top = hits[0]?.score || 1;
      for (const h of hits) { const c = bible.verses[h.vi].ch; target[c] = Math.max(target[c], Math.max(0.25, h.score / top)); }
      cites = hits.slice(0, 4).map((h: { vi: number }) => ({ vi: h.vi, vj: h.vi, role: 'hit' as const }));
    } else {
      lastMode = 'quote';
      const r = bible.checkQuote(q);
      lastResult = r;
      const cands = bible.search(q, 40);
      const top = cands[0]?.score || 1;
      for (const h of cands) { const c = bible.verses[h.vi].ch; target[c] = Math.max(target[c], Math.max(0.2, (h.score / top) * 0.8)); }
      cites = [];
      if (r.best && r.verdict !== 'none') { cites.push({ vi: r.best.vi, vj: r.best.vj, role: 'best' }); target[bible.verses[r.best.vi].ch] = 1; }
      const others = r.verdict === 'none' ? bible.search(q, 3) : r.others.slice(0, 2);
      for (const o of others) cites.push({ vi: o.vi, vj: o.vi, role: 'hit' });
    }
    refs = cites.map((c) => bible.verses[c.vi].ch);
    citedCh = new Set(refs);
    render();
    wires.innerHTML = '';
    scanStart = performance.now();
    scanT = SCAN_MS ? 0 : 1;
    if (!SCAN_MS) requestAnimationFrame(() => placeWires(false));
    kick();
    const label = q.length > 24 ? q.slice(0, 23) + '…' : q;
    await append(label, { q, mode: lastMode, verdict: lastResult.verdict, cites: cites.map((c) => [bible.ref(c.vi, c.vj), current[bible.verses[c.vi].ch]]) }, [...new Set(refs)]);
    renderChain();
    updateTamper();
    statusEl.textContent = `Checked against all ${bible.verses.length.toLocaleString()} verses in your browser. Logged as entry #${chain.length - 1}, chained to the hash before it.`;
  };

  // ---------- tampering ----------
  const target0 = () => cites[0];
  const flip = (t: string) => {
    const rules: [RegExp, string][] = [
      [/\bthe love of money\b/i, 'money'],
      [/\bnot /i, ''],
      [/\bbefore destruction\b/i, 'before success'],
      [/\btruth\b/i, 'law'],
      [/\bGod\b/, 'the king'],
    ];
    for (const [re, rep] of rules) if (re.test(t)) return t.replace(re, rep);
    return t.replace(/\b(\w{5,})\b/, 'nothing');
  };
  const updateTamper = () => {
    const bad = changed();
    if (bad.length) { tamperBtn.textContent = 'Undo the edit'; tamperBtn.disabled = false; return; }
    const c = target0();
    tamperBtn.disabled = !c;
    tamperBtn.textContent = c ? `Change one word in ${shortRef(c.vi)}` : 'Change one word in a cited verse';
  };
  tamperBtn.addEventListener('click', async () => {
    if (changed().length) {
      for (const [vi, t] of original) { const v = bible.verses[vi]; v.t = t; CH[v.ch].vs[v.v - 1] = t; current[v.ch] = recorded[v.ch]; }
      original.clear();
      statusEl.textContent = 'Edit undone. Every chapter hashes to what was logged again.';
    } else {
      const c = target0();
      if (!c) return;
      const v = bible.verses[c.vi];
      original.set(c.vi, v.t);
      v.t = flip(v.t);
      CH[v.ch].vs[v.v - 1] = v.t;
      current[v.ch] = await sha(chText(v.ch));
      glitchUntil.set(v.ch, performance.now() + (reduce ? 0 : 800));
      const used = chain.filter((e) => e.chs.includes(v.ch)).map((e) => '#' + e.i);
      statusEl.textContent = `${chName(v.ch)} now hashes to ${current[v.ch].slice(0, 8)}, not the ${recorded[v.ch].slice(0, 8)} logged in entry #0. The log flags it, and every check that relied on it (${used.join(', ')}).`;
    }
    render();
    renderChain();
    updateTamper();
    placeWires(false);
    kick();
  });

  // ---------- input ----------
  form.addEventListener('submit', (e) => { e.preventDefault(); run(input.value); });
  document.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach((b) =>
    b.addEventListener('click', () => { input.value = b.dataset.ask!; run(b.dataset.ask!); }));
  hitsEl.addEventListener('pointerover', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-ch]');
    const h = li ? +li.dataset.ch! : -1;
    if (h !== hover) { hover = h; placeWires(false); kick(); }
  });
  hitsEl.addEventListener('pointerleave', () => { hover = -1; placeWires(false); kick(); });

  canvas.addEventListener('pointermove', (e) => {
    const zr = zone.getBoundingClientRect();
    const x = e.clientX - zr.left, y = e.clientY - zr.top;
    const b = Math.floor((x - R.x) / colW);
    const k = Math.floor((base - y) / cellH);
    if (b < 0 || b >= NB || k < 0 || k >= nCh[b] || y > base) { tip.hidden = true; if (hover !== -1) { hover = -1; kick(); } return; }
    const i = firstCh[b] + k;
    const c = CH[i];
    const n = c.vs.filter(Boolean).length;
    tip.innerHTML = `<b>${esc(chName(i))} · ${n} verses</b>${esc(c.vs[0].slice(0, 140))}${c.vs[0].length > 140 ? '…' : ''}`;
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(W - tw - 8, x + 14))}px`;
    tip.style.top = `${y - th - 12 < 0 ? y + 18 : y - th - 12}px`;
    if (hover !== i) { hover = i; kick(); }
  });
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; hover = -1; kick(); });

  new ResizeObserver(() => { layout(); placeWires(false); kick(); }).observe(zone);

  await document.fonts.load('10px "IBM Plex Mono"').catch(() => {});
  layout();
  renderChain();
  zone.classList.add('ready');
  input.value = DEFAULT_Q;
  run(DEFAULT_Q);
}
