// Builds the compact Bible file the hero loads (public/data/bible-web.json)
// from the lab demo's World English Bible pack (public domain, ebible.org engwebp).
//
//   node tools/build-hero-bible.mjs <docs.json from the lab's bible pack>

import { readFileSync, writeFileSync } from 'node:fs';

const src = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const ch = [];
for (const v of src.verses) {
  const last = ch[ch.length - 1];
  if (!last || last[0] !== v.b || last[1] !== v.c) ch.push([v.b, v.c, []]);
  const cur = ch[ch.length - 1][2];
  while (cur.length < v.v - 1) cur.push(''); // keep verse numbers aligned if any are missing
  cur.push(v.t);
}
writeFileSync(new URL('../public/data/bible-web.json', import.meta.url), JSON.stringify({ source: src.source, books: src.books, ch }));
console.error(`${ch.length} chapters, ${src.verses.length} verses`);
