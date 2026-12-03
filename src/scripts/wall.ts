// The evidence wall in the hero. Everything here runs in the visitor's tab:
// BM25 search over 300 synthetic messages (the same code the lab demo uses),
// a SHA-256 per message, and a hash-chained log of every query. "Change one
// word" edits a cited message so you can watch the log catch it.

type Msg = { id: string; time: string; from: string; to: string; text: string };
type Hit = { message: Msg; score: number; pos: number };
type Entry = { i: number; kind: 'evidence' | 'query'; label: string; ids: string[]; prev: string; hash: string };

const LAB = '/lab/private-ai';
const DEFAULT_Q = 'Did the owner agree to pay for overtime?';
const AMBER = [255, 194, 14];
const RED = [255, 107, 87];
const SENDER = ['#ffc20e', '#7cd4a6', '#9fbaff', '#ff8a6b', '#c9a2ff', '#5fd0d8', '#e8dc7a'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GLYPHS = '#$%&*+=<>?/\\|[]{}01';

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmtDate = (t: string) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(t); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}` : t; };
const short = (from: string) => from.replace(/\s*\(.*\)$/, '');

export async function initWall() {
  const zone = $('#wallzone');
  const canvas = $<HTMLCanvasElement>('#wall');
  const wires = $<SVGSVGElement>('#wires');
  const box = $('#console');
  const form = $<HTMLFormElement>('#ask');
  const input = $<HTMLInputElement>('#askIn');
  const hitsEl = $('#hits');
  const chainEl = $('#chain');
  const tamperBtn = $<HTMLButtonElement>('#tamper');
  const statusEl = $('#wallStatus');
  const tip = $('#walltip');
  const ctx = canvas.getContext('2d')!;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [ev, sh] = await Promise.all([
    import(/* @vite-ignore */ `${LAB}/js/evidence.js`),
    import(/* @vite-ignore */ `${LAB}/js/sha256.js`),
  ]);
  const csv = await fetch(`${LAB}/data/synthetic-construction-delay.csv`).then((r) => r.text());
  const messages: Msg[] = ev.toMessages(ev.parseCSV(csv)).messages;
  const index = new ev.Index(messages);
  const sha: (s: string) => Promise<string> = sh.sha256Hex;
  const N = messages.length;

  // ---------- fingerprints ----------
  const key = (m: Msg) => JSON.stringify([m.id, m.time, m.from, m.to, m.text]);
  const originalText = messages.map((m) => m.text);
  const recorded = await Promise.all(messages.map((m) => sha(key(m))));
  const current = recorded.slice();
  const fingerprint = await sha(recorded.join(''));
  $('#fp').textContent = fingerprint.slice(0, 12);

  const chain: Entry[] = [];
  const append = async (kind: Entry['kind'], label: string, payload: unknown, ids: string[]) => {
    const prev = chain.length ? chain[chain.length - 1].hash : '0'.repeat(64);
    const hash = await sha(JSON.stringify({ i: chain.length, kind, payload, prev }));
    chain.push({ i: chain.length, kind, label, ids, prev, hash });
  };
  await append('evidence', `${N} messages`, { fingerprint }, []);

  const changed = () => messages.filter((_, i) => current[i] !== recorded[i]).map((m) => m.id);

  const renderChain = () => {
    const bad = new Set(changed());
    chainEl.innerHTML = chain.slice(-4).map((e) => {
      const hit = e.kind === 'evidence' ? [...bad] : e.ids.filter((id) => bad.has(id));
      const ok = hit.length === 0;
      const why = ok ? '✓ matches' : e.kind === 'evidence' ? `✕ ${hit[0]} changed` : `✕ cites ${hit[0]}`;
      return `<li class="blk${ok ? '' : ' broken'}"><b>#${e.i}</b><span>${esc(e.label)}</span><code>${e.hash.slice(0, 8)}</code><small>prev ${e.prev.slice(0, 8)}</small><em>${why}</em></li>`;
    }).join('');
  };

  // ---------- layout ----------
  const senders = new Map<string, string>();
  messages.forEach((m) => { if (!senders.has(m.from)) senders.set(m.from, SENDER[senders.size % SENDER.length]); });
  let W = 0, H = 0, dpr = 1;
  let R = { x: 0, y: 0, w: 0, h: 0 };
  let side = true, fs = 10, charW = 6, lineH = 14, colW = 120, rows = 1, cols = 1, headH = 22;
  let offY = 0, offFrom = 0, offTo = 0;

  const layout = () => {
    const zr = zone.getBoundingClientRect();
    const cr = box.getBoundingClientRect();
    W = zr.width; H = zr.height;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    wires.setAttribute('viewBox', `0 0 ${W} ${H}`);
    side = cr.left - zr.left > W * 0.4;
    R = side
      ? { x: innerWidth >= 1360 ? 104 : 18, y: 18, w: cr.left - zr.left - (innerWidth >= 1360 ? 138 : 52), h: H - 36 }
      : { x: 14, y: 10, w: W - 28, h: cr.top - zr.top - 24 };
    fs = side ? 10 : 9.5;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `${fs}px "IBM Plex Mono", ui-monospace, monospace`;
    charW = ctx.measureText('M').width;
    cols = Math.max(1, Math.floor(R.w / (side ? 112 : 104)));
    rows = Math.ceil(N / cols);
    lineH = Math.min(16, (R.h - headH) / rows);
    if (lineH < 11.5) lineH = side ? 11.5 : 13;
    colW = R.w / cols;
  };
  const cellX = (i: number) => R.x + Math.floor(i / rows) * colW;
  const cellY = (i: number) => R.y + headH + (i % rows) * lineH - offY;
  const maxOff = () => Math.max(0, headH + rows * lineH - R.h);
  const label = (i: number) => {
    const m = messages[i];
    const t = `${m.id.slice(2)} ${m.text}`;
    const n = Math.max(4, Math.floor((colW - 16) / charW));
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  };

  // ---------- state ----------
  const glow = new Float32Array(N);
  const target = new Float32Array(N);
  let cited: number[] = [];
  let hover = -1;
  let scanT = 1, scanStart = 0;
  const SCAN_MS = reduce ? 0 : 1100;
  const glitchUntil = new Map<number, number>();
  let raf = 0;

  const draw = (now: number) => {
    raf = 0;
    let busy = false;
    if (scanT < 1) {
      scanT = Math.min(1, (now - scanStart) / SCAN_MS);
      busy = scanT < 1;
      const e = 1 - Math.pow(1 - scanT, 3);
      offY = offFrom + (offTo - offFrom) * e;
      if (!busy) placeWires(true);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.font = `${fs}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.textBaseline = 'middle';

    // column headers: the date each column starts on
    ctx.fillStyle = 'rgba(238,240,236,.42)';
    for (let c = 0; c < cols; c++) {
      const m = messages[c * rows];
      if (m) ctx.fillText(fmtDate(m.time).toUpperCase(), R.x + c * colW + 9, R.y + 6);
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(R.x - 4, R.y + headH - 6, R.w + 8, R.h - headH + 6); ctx.clip();

    const scanX = R.x + scanT * (R.w + 40) - 20;
    const tampered = new Set(changed());
    for (let i = 0; i < N; i++) {
      const y = cellY(i) + lineH / 2;
      if (y < R.y + headH - lineH || y > R.y + R.h + lineH) continue;
      const x = cellX(i);
      const passed = x < scanX;
      const g = passed ? (glow[i] += (target[i] - glow[i]) * 0.35) : glow[i];
      if (Math.abs(target[i] - glow[i]) > 0.01) busy = true;
      const isCited = cited.includes(i);
      const isBad = tampered.has(messages[i].id);
      let text = label(i);
      const gu = glitchUntil.get(i);
      if (gu && now < gu) {
        busy = true;
        text = text.replace(/[^\s]/g, (ch) => (Math.random() < 0.45 ? GLYPHS[(Math.random() * GLYPHS.length) | 0] : ch));
      }
      if ((isCited && passed) || i === hover) {
        const c = isBad ? RED : AMBER;
        ctx.fillStyle = `rgba(${c},${i === hover ? 0.24 : 0.14})`;
        ctx.fillRect(x + 2, y - lineH / 2 + 0.5, colW - 8, lineH - 1);
        ctx.strokeStyle = `rgba(${c},.85)`;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 2.5, y - lineH / 2 + 1, colW - 9, lineH - 2);
      }
      ctx.fillStyle = senders.get(messages[i].from)!;
      ctx.globalAlpha = 0.35 + 0.65 * g;
      ctx.fillRect(x + 5, y - 2, 3, 4);
      ctx.globalAlpha = 1;
      if (isBad) ctx.fillStyle = `rgba(${RED},.95)`;
      else if (isCited && passed) ctx.fillStyle = '#ffffff';
      else if (g > 0.02) ctx.fillStyle = `rgba(${AMBER},${0.25 + 0.75 * g})`;
      else ctx.fillStyle = 'rgba(238,240,236,.17)';
      ctx.fillText(text, x + 12, y + 0.5);
    }
    if (scanT < 1) {
      const grad = ctx.createLinearGradient(scanX - 60, 0, scanX + 4, 0);
      grad.addColorStop(0, 'rgba(255,194,14,0)');
      grad.addColorStop(1, 'rgba(255,194,14,.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(scanX - 60, R.y + headH - 6, 64, R.h);
      ctx.fillStyle = 'rgba(255,194,14,.9)';
      ctx.fillRect(scanX, R.y + headH - 6, 1.5, R.h);
    }
    ctx.restore();
    if (busy) kick();
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

  // ---------- wires from results to the wall ----------
  const placeWires = (animate: boolean) => {
    const zr = zone.getBoundingClientRect();
    const tampered = new Set(changed());
    const paths: string[] = [];
    hitsEl.querySelectorAll<HTMLElement>('li[data-pos]').forEach((li) => {
      const i = +li.dataset.pos!;
      const chip = li.querySelector('.cchip')!.getBoundingClientRect();
      const y1 = cellY(i) + lineH / 2;
      if (y1 < R.y + headH - 4 || y1 > R.y + R.h) return;
      const x1 = cellX(i) + colW - 6;
      const x2 = chip.left - zr.left - 4, y2 = chip.top - zr.top + chip.height / 2;
      const d = side
        ? `M${x1},${y1} C${x1 + (x2 - x1) * 0.5},${y1} ${x2 - (x2 - x1) * 0.5},${y2} ${x2},${y2}`
        : `M${cellX(i) + colW / 2},${y1 + lineH / 2} C${cellX(i) + colW / 2},${y1 + (y2 - y1) * 0.5} ${x2 - 30},${y2} ${x2},${y2}`;
      const bad = tampered.has(messages[i].id);
      paths.push(`<path class="wire${bad ? ' bad' : ''}${i === hover ? ' hot' : ''}" d="${d}"/><circle class="wdot${bad ? ' bad' : ''}" cx="${x2}" cy="${y2}" r="2.5"/>`);
    });
    wires.innerHTML = paths.join('');
    if (animate && !reduce) wires.querySelectorAll<SVGPathElement>('path').forEach((p, k) => {
      const len = p.getTotalLength();
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.getBoundingClientRect();
      p.style.transition = `stroke-dashoffset .7s cubic-bezier(.2,.7,.2,1) ${k * 0.08}s`;
      p.style.strokeDashoffset = '0';
    });
  };

  // ---------- results ----------
  const renderHits = (q: string, hits: Hit[]) => {
    const terms = new Set<string>(ev.tokenize(q));
    const tampered = new Set(changed());
    hitsEl.innerHTML = hits.length ? hits.map((h) => {
      const i = h.pos, m = h.message, bad = tampered.has(m.id);
      const words = m.text.split(/(\s+)/).map((w) => {
        const t = ev.tokenize(w)[0];
        return t && terms.has(t) ? `<mark>${esc(w)}</mark>` : esc(w);
      }).join('');
      const body = bad
        ? `<span class="edited">${esc(m.text)}</span><span class="was">Logged as: “${esc(originalText[i])}”</span>`
        : `“${words}”`;
      return `<li data-pos="${i}"${bad ? ' class="bad"' : ''}><span class="cchip">${m.id}</span><div><span class="meta">${fmtDate(m.time)} · ${esc(short(m.from))}</span><p>${body}</p></div></li>`;
    }).join('') : '<li class="none">No messages match. Try words like overtime, notice, steel or inspection.</li>';
  };

  let lastHits: Hit[] = [];
  let lastQ = '';
  const run = async (q: string) => {
    q = q.trim();
    if (!q) return;
    lastQ = q;
    const hits: Hit[] = index.search(q, 14);
    const top = hits[0]?.score || 1;
    target.fill(0);
    glow.fill(0);
    hits.forEach((h) => (target[h.pos] = Math.max(0.25, h.score / top)));
    lastHits = hits.slice(0, 4);
    cited = lastHits.map((h) => h.pos);
    renderHits(q, lastHits);
    wires.innerHTML = '';
    offFrom = offY;
    offTo = cited.length ? Math.min(maxOff(), Math.max(0, headH + (cited[0] % rows) * lineH - R.h / 2)) : 0;
    scanStart = performance.now();
    scanT = SCAN_MS ? 0 : 1;
    if (!SCAN_MS) { offY = offTo; requestAnimationFrame(() => placeWires(false)); }
    kick();
    const ids = lastHits.map((h) => h.message.id);
    await append('query', q.length > 26 ? q.slice(0, 25) + '…' : q, { q, cited: ids.map((id) => [id, current[messages.findIndex((m) => m.id === id)]]) }, ids);
    renderChain();
    updateTamper();
    statusEl.textContent = hits.length
      ? `Searched ${N} messages in your browser. ${hits.length} matched; the top ${lastHits.length} are cited and logged as entry #${chain.length - 1}.`
      : `Searched ${N} messages. Nothing matched, and the empty result was still logged as entry #${chain.length - 1}.`;
  };

  // ---------- tampering ----------
  const PAST: Record<string, string> = { pay: 'paid', say: 'said', send: 'sent', agree: 'agreed', approve: 'approved' };
  const flip = (t: string) => {
    const rules: [RegExp, (...a: string[]) => string][] = [
      [/\b(didn't|did not|won't|will not) (\w+)/i, (_m, _n, v) => PAST[v.toLowerCase()] || (v.endsWith('e') ? v + 'd' : v + 'ed')],
      [/\bnot /i, () => ''],
      [/\bGo ahead with\b/, () => 'Hold off on'],
      [/\b(\d+)\b/, (m) => String(+m + 3)],
    ];
    for (const [re, fn] of rules) if (re.test(t)) return t.replace(re, fn as never);
    return 'Not confirmed: ' + t;
  };
  const updateTamper = () => {
    const bad = changed();
    if (bad.length) { tamperBtn.textContent = `Undo the edit to ${bad[0]}`; tamperBtn.disabled = false; return; }
    const m = lastHits[0]?.message;
    tamperBtn.disabled = !m;
    tamperBtn.textContent = m ? `Change one word in ${m.id}` : 'Change one word in a cited message';
  };
  tamperBtn.addEventListener('click', async () => {
    const bad = changed();
    if (bad.length) {
      for (const id of bad) { const i = messages.findIndex((m) => m.id === id); messages[i].text = originalText[i]; current[i] = recorded[i]; }
      statusEl.textContent = 'Edit undone. Every hash matches what was logged again.';
    } else {
      const m = lastHits[0]?.message;
      if (!m) return;
      const i = messages.indexOf(m);
      m.text = flip(m.text);
      current[i] = await sha(key(m));
      glitchUntil.set(i, performance.now() + (reduce ? 0 : 700));
      const hits = chain.filter((e) => e.ids.includes(m.id)).map((e) => '#' + e.i);
      statusEl.textContent = `${m.id} now hashes to ${current[i].slice(0, 8)}, not the ${recorded[i].slice(0, 8)} logged in entry #0. The log flags it, and every answer that cited it (${hits.join(', ')}).`;
    }
    renderHits(lastQ, lastHits);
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
    const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-pos]');
    const h = li ? +li.dataset.pos! : -1;
    if (h !== hover) { hover = h; placeWires(false); kick(); }
  });
  hitsEl.addEventListener('pointerleave', () => { hover = -1; placeWires(false); kick(); });

  canvas.addEventListener('pointermove', (e) => {
    const zr = zone.getBoundingClientRect();
    const x = e.clientX - zr.left, y = e.clientY - zr.top;
    const c = Math.floor((x - R.x) / colW), r = Math.floor((y + offY - R.y - headH) / lineH);
    const i = c * rows + r;
    if (x < R.x || x > R.x + R.w || y < R.y + headH || y > R.y + R.h || c < 0 || c >= cols || r < 0 || r >= rows || i >= N) {
      tip.hidden = true; if (hover !== -1 && !cited.includes(hover)) { hover = -1; kick(); } return;
    }
    const m = messages[i];
    tip.innerHTML = `<b>${m.id} · ${fmtDate(m.time)} · ${esc(short(m.from))}</b>${esc(m.text)}`;
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.min(W - tw - 8, x + 14)}px`;
    tip.style.top = `${y + 18 + th > H ? y - th - 10 : y + 18}px`;
    if (hover !== i) { hover = i; kick(); }
  });
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; hover = -1; kick(); });

  new ResizeObserver(() => { layout(); offY = offTo = Math.min(offTo, maxOff()); placeWires(false); kick(); }).observe(zone);

  await document.fonts.load('10px "IBM Plex Mono"').catch(() => {});
  layout();
  renderChain();
  zone.classList.add('ready');
  input.value = DEFAULT_Q;
  run(DEFAULT_Q);
}
