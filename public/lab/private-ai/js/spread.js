// "Where the evidence sits": a strip across the whole document set.
// Bible: x runs Genesis 1:1 to Revelation 22:21, one bar per book, bar width
// proportional to the book's length. Enron (and dated files): x is time,
// one bar per month. Bar height = how many search candidates came from there.
// Dots = the quotes the case actually uses, coloured by stance.

const NS = "http://www.w3.org/2000/svg";
const W = 1000;
const H = 200;
const BAR_TOP = 22;
const BAR_BOTTOM = 112;
const DOT_Y = [132, 150, 168];

function svg(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

const LABELED_BOOKS = new Set(["Genesis", "Psalms", "Isaiah", "Matthew", "Romans"]);
const SHORT = { Genesis: "Gen", Psalms: "Ps", Isaiah: "Isa", Matthew: "Matt", Romans: "Rom" };

function bibleAxis(pack) {
  if (pack._axis) return pack._axis;
  const n = pack.verses.length;
  const starts = [];
  pack.verses.forEach((v, i) => {
    if (i === 0 || v.b !== pack.verses[i - 1].b) starts.push(i);
  });
  const bins = starts.map((s, k) => ({
    x0: (s / n) * W,
    x1: ((k + 1 < starts.length ? starts[k + 1] : n) / n) * W,
    label: pack.books[k],
    count: 0,
  }));
  const bookOfVerse = (i) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  pack._axis = {
    bins,
    starts,
    n,
    bookOfVerse,
    ntStart: (starts[39] / n) * W,
    xOfPassage: (i) => (pack.passages[i].from / n) * W,
    binOfPassage: (i) => bookOfVerse(pack.passages[i].from),
    xOfCite: (cite) => {
      const r = pack.parseRef(cite);
      return r ? (((r.span[0] + r.span[1]) / 2) / n) * W : null;
    },
    title: (k) => bins[k].label,
  };
  return pack._axis;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function timeAxis(pack) {
  if (pack._axis) return pack._axis;
  const dates = pack.docs.map((d) => d.date).filter(Boolean).sort();
  if (!dates.length) return null;
  const [y0, m0] = dates[0].split("-").map(Number);
  const [y1, m1] = dates[dates.length - 1].split("-").map(Number);
  const months = (y1 - y0) * 12 + (m1 - m0) + 1;
  const bins = [];
  for (let k = 0; k < months; k++) {
    const y = y0 + Math.floor((m0 - 1 + k) / 12);
    const m = ((m0 - 1 + k) % 12) + 1;
    bins.push({ x0: (k / months) * W, x1: ((k + 1) / months) * W, label: `${MONTHS[m - 1]} ${y}`, y, m, count: 0 });
  }
  const xOfDate = (d) => {
    if (!d) return null;
    const [y, m, day] = d.split("-").map(Number);
    const k = (y - y0) * 12 + (m - m0) + (day - 1) / 31;
    return Math.max(0, Math.min(W, (k / months) * W));
  };
  const binOfDate = (d) => {
    const [y, m] = d.split("-").map(Number);
    return (y - y0) * 12 + (m - m0);
  };
  pack._axis = {
    bins,
    xOfPassage: (i) => xOfDate(pack.byId.get(pack.passages[i].doc).date),
    binOfPassage: (i) => {
      const d = pack.byId.get(pack.passages[i].doc).date;
      return d ? binOfDate(d) : -1;
    },
    xOfCite: (cite) => xOfDate(pack.dateOf(cite)),
    title: (k) => bins[k].label,
  };
  return pack._axis;
}

// pool: passage indices the search surfaced; marks: [{cite, stance, quote}]
export function spreadChart(pack, pool, marks, onOpen, caption) {
  const axis = pack.name === "bible" ? bibleAxis(pack) : pack.dated ? timeAxis(pack) : null;
  if (!axis) return null;
  const counts = new Array(axis.bins.length).fill(0);
  for (const i of pool) {
    const k = axis.binOfPassage(i);
    if (k >= 0 && k < counts.length) counts[k]++;
  }
  const max = Math.max(1, ...counts);

  const fig = document.createElement("figure");
  fig.className = "spread";
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": caption });

  // Alternating background bands make book or month boundaries readable.
  axis.bins.forEach((b, k) => {
    root.append(svg("rect", { x: b.x0, y: BAR_TOP, width: Math.max(0.5, b.x1 - b.x0), height: BAR_BOTTOM - BAR_TOP, class: k % 2 ? "band odd" : "band" }));
  });
  if (axis.ntStart) root.append(svg("line", { x1: axis.ntStart, x2: axis.ntStart, y1: 2, y2: H - 22, class: "divider" }));

  // Histogram of search candidates.
  axis.bins.forEach((b, k) => {
    if (!counts[k]) return;
    const h = ((BAR_BOTTOM - BAR_TOP) * counts[k]) / max;
    const r = svg("rect", { x: b.x0 + 0.5, y: BAR_BOTTOM - h, width: Math.max(1.5, b.x1 - b.x0 - 1), height: h, class: "bar" });
    r.append(svg("title", {}, `${axis.title(k)}: ${counts[k]} search candidate${counts[k] === 1 ? "" : "s"}`));
    root.append(r);
  });
  root.append(svg("line", { x1: 0, x2: W, y1: BAR_BOTTOM, y2: BAR_BOTTOM, class: "axis" }));

  // Dots for quotes used, staggered into three rows when they'd overlap.
  const placed = [];
  for (const m of marks) {
    const x = axis.xOfCite(m.cite);
    if (x == null) continue;
    let row = 0;
    while (row < DOT_Y.length - 1 && placed.some((p) => p.row === row && Math.abs(p.x - x) < 14)) row++;
    placed.push({ x, row });
    const g = svg("g", { class: `mark ${m.stance}`, tabindex: "0", role: "button", "aria-label": `${m.cite}, ${m.stance}` });
    g.append(svg("line", { x1: x, x2: x, y1: BAR_BOTTOM, y2: DOT_Y[row], class: "stem" }));
    g.append(svg("circle", { cx: x, cy: DOT_Y[row], r: 7 }));
    g.append(svg("title", {}, `${m.cite} (${m.stance})${m.quote ? `: “${m.quote.slice(0, 120)}”` : ""}`));
    g.addEventListener("click", () => onOpen(m.cite));
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onOpen(m.cite);
      }
    });
    root.append(g);
  }

  // Axis labels.
  if (pack.name === "bible") {
    axis.bins.forEach((b) => {
      if (LABELED_BOOKS.has(b.label)) root.append(svg("text", { x: b.x0 + 2, y: H - 4, class: "label" }, SHORT[b.label]));
    });
    root.append(svg("text", { x: W - 2, y: H - 4, class: "label", "text-anchor": "end" }, "Rev"));
    root.append(svg("text", { x: 4, y: 15, class: "label faint" }, "Old Testament"));
    root.append(svg("text", { x: axis.ntStart + 6, y: 15, class: "label faint" }, "New Testament"));
  } else {
    axis.bins.forEach((b) => {
      if (b.m === 1 || b === axis.bins[0]) root.append(svg("text", { x: b.x0 + 2, y: H - 4, class: "label" }, b.m === 1 ? String(b.y) : b.label));
    });
  }

  fig.append(root);
  if (pack.name === "bible") {
    const close = closeUp(pack, axis, pool, marks, onOpen);
    if (close) fig.append(close);
  }
  const cap = document.createElement("figcaption");
  cap.className = "small muted";
  cap.textContent = caption;
  fig.append(cap);
  return fig;
}

const ABBR = ["Gen","Exod","Lev","Num","Deut","Josh","Judg","Ruth","1 Sam","2 Sam","1 Kgs","2 Kgs","1 Chr","2 Chr","Ezra","Neh","Esth","Job","Ps","Prov","Eccl","Song","Isa","Jer","Lam","Ezek","Dan","Hos","Joel","Amos","Obad","Jonah","Mic","Nah","Hab","Zeph","Hag","Zech","Mal","Matt","Mark","Luke","John","Acts","Rom","1 Cor","2 Cor","Gal","Eph","Phil","Col","1 Thess","2 Thess","1 Tim","2 Tim","Titus","Phlm","Heb","Jas","1 Pet","2 Pet","1 John","2 John","3 John","Jude","Rev"];

// Close-up for the Bible: only books with candidates or quotes, equal widths,
// dots placed by verse position within the book. Short letters like Galatians
// get as much room as Psalms.
function closeUp(pack, axis, pool, marks, onOpen) {
  const books = new Map();
  const touch = (b) => {
    if (!books.has(b)) books.set(b, { count: 0, marks: [] });
    return books.get(b);
  };
  for (const i of pool) touch(axis.bookOfVerse(pack.passages[i].from)).count++;
  for (const m of marks) {
    const r = pack.parseRef(m.cite);
    if (r) touch(axis.bookOfVerse(r.span[0])).marks.push({ ...m, v: (r.span[0] + r.span[1]) / 2 });
  }
  const weight = ([, d]) => d.count + d.marks.length * 3;
  const list = [...books.entries()].sort((a, b) => weight(b) - weight(a)).slice(0, 14).sort((a, b) => a[0] - b[0]);
  if (list.length < 2) return null;
  const HC = 150;
  const top = 8;
  const bottom = 70;
  const gap = 8;
  const segW = (W - gap * (list.length - 1)) / list.length;
  const max = Math.max(1, ...list.map(([, d]) => d.count));
  const root = svg("svg", { viewBox: `0 0 ${W} ${HC}`, role: "img", "aria-label": "Close-up of the books with matches", class: "closeup" });
  list.forEach(([b, d], k) => {
    const x0 = k * (segW + gap);
    const start = axis.starts[b];
    const end = b + 1 < axis.starts.length ? axis.starts[b + 1] : axis.n;
    root.append(svg("rect", { x: x0, y: top, width: segW, height: bottom - top, class: "band" }));
    const h = ((bottom - top) * d.count) / max;
    const bar = svg("rect", { x: x0, y: bottom - h, width: segW, height: h, class: "bar" });
    bar.append(svg("title", {}, `${pack.books[b]}: ${d.count} search candidate${d.count === 1 ? "" : "s"}`));
    root.append(bar);
    root.append(svg("line", { x1: x0, x2: x0 + segW, y1: bottom, y2: bottom, class: "axis" }));
    const placed = [];
    for (const m of d.marks) {
      const x = x0 + ((m.v - start) / Math.max(1, end - start)) * segW;
      let row = 0;
      while (row < 2 && placed.some((p) => p.row === row && Math.abs(p.x - x) < 14)) row++;
      placed.push({ x, row });
      const y = 88 + row * 18;
      const g = svg("g", { class: `mark ${m.stance}`, tabindex: "0", role: "button", "aria-label": `${m.cite}, ${m.stance}` });
      g.append(svg("line", { x1: x, x2: x, y1: bottom, y2: y, class: "stem" }));
      g.append(svg("circle", { cx: x, cy: y, r: 7 }));
      g.append(svg("title", {}, `${m.cite} (${m.stance})${m.quote ? `: “${m.quote.slice(0, 120)}”` : ""}`));
      g.addEventListener("click", () => onOpen(m.cite));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(m.cite);
        }
      });
      root.append(g);
    }
    const name = pack.books[b];
    const label = segW > 130 ? name : ABBR[b];
    root.append(svg("text", { x: x0 + segW / 2, y: HC - 4, class: "label", "text-anchor": "middle" }, label));
  });
  return root;
}
