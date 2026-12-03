import { readFileSync } from 'node:fs';
import { Bible, isQuestion } from '../src/scripts/biblesearch.js';
const t0 = performance.now();
const bible = new Bible(JSON.parse(readFileSync(new URL('../public/data/bible-web.json', import.meta.url), 'utf8')));
console.log(`indexed ${bible.verses.length} verses in ${(performance.now() - t0).toFixed(0)} ms`);
const cases = [
  ['Money is the root of all evil', 'close', '1 Timothy 6:10'],
  ['God helps those who help themselves', 'none'],
  ['Cleanliness is next to godliness', 'none'],
  ['Pride goes before a fall', 'close', 'Proverbs 16:18'],
  ['Be still, and know that I am God', 'exact', 'Psalms 46:10'],
  ['The truth will set you free', 'close', 'John 8:32'],
  ['Spare the rod, spoil the child', 'none'],
  ['In the beginning, God created the heavens and the earth', 'exact', 'Genesis 1:1'],
  ['This too shall pass', 'none'],
  ['Suffering produces perseverance', null],
];
let fail = 0;
for (const [q, want, ref] of cases) {
  const t = performance.now();
  const r = bible.checkQuote(q);
  const got = r.best ? bible.ref(r.best.vi, r.best.vj) : '-';
  const ok = want === null || (r.verdict === want && (!ref || got.startsWith(ref)));
  if (!ok) fail++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${r.verdict.padEnd(5)} ${(performance.now() - t).toFixed(0).padStart(3)}ms  ${q}  →  ${got}  cov ${r.best?.cov.toFixed(2)} content ${r.best?.contentCov.toFixed(2)}`);
}
for (const q of ['What does the Bible say about worry?', 'What does it say about forgiveness?', 'Who was the first king of Israel?']) {
  console.log(isQuestion(q), bible.search(q, 4).map((h) => bible.ref(h.vi)).join(', '));
}
process.exit(fail ? 1 : 0);
