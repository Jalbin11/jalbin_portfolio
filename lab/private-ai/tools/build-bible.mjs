// Builds the Bible pack from the World English Bible (public domain),
// verse-per-line edition from ebible.org (engwebp_vpl.zip).
//
//   node build-bible.mjs <engwebp_vpl.txt> <out dir>

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [, , inFile, outDir] = process.argv;
if (!inFile || !outDir) throw new Error("usage: node build-bible.mjs <engwebp_vpl.txt> <out dir>");

// USFM-style codes used by ebible.org, in canonical order, with display names.
export const BOOKS = [
  ["GEN", "Genesis"], ["EXO", "Exodus"], ["LEV", "Leviticus"], ["NUM", "Numbers"], ["DEU", "Deuteronomy"],
  ["JOS", "Joshua"], ["JDG", "Judges"], ["RUT", "Ruth"], ["1SA", "1 Samuel"], ["2SA", "2 Samuel"],
  ["1KI", "1 Kings"], ["2KI", "2 Kings"], ["1CH", "1 Chronicles"], ["2CH", "2 Chronicles"], ["EZR", "Ezra"],
  ["NEH", "Nehemiah"], ["EST", "Esther"], ["JOB", "Job"], ["PSA", "Psalms"], ["PRO", "Proverbs"],
  ["ECC", "Ecclesiastes"], ["SOL", "Song of Solomon"], ["ISA", "Isaiah"], ["JER", "Jeremiah"], ["LAM", "Lamentations"],
  ["EZE", "Ezekiel"], ["DAN", "Daniel"], ["HOS", "Hosea"], ["JOE", "Joel"], ["AMO", "Amos"],
  ["OBA", "Obadiah"], ["JON", "Jonah"], ["MIC", "Micah"], ["NAH", "Nahum"], ["HAB", "Habakkuk"],
  ["ZEP", "Zephaniah"], ["HAG", "Haggai"], ["ZEC", "Zechariah"], ["MAL", "Malachi"], ["MAT", "Matthew"],
  ["MAR", "Mark"], ["LUK", "Luke"], ["JOH", "John"], ["ACT", "Acts"], ["ROM", "Romans"],
  ["1CO", "1 Corinthians"], ["2CO", "2 Corinthians"], ["GAL", "Galatians"], ["EPH", "Ephesians"], ["PHI", "Philippians"],
  ["COL", "Colossians"], ["1TH", "1 Thessalonians"], ["2TH", "2 Thessalonians"], ["1TI", "1 Timothy"], ["2TI", "2 Timothy"],
  ["TIT", "Titus"], ["PHM", "Philemon"], ["HEB", "Hebrews"], ["JAM", "James"], ["1PE", "1 Peter"],
  ["2PE", "2 Peter"], ["1JO", "1 John"], ["2JO", "2 John"], ["3JO", "3 John"], ["JUD", "Jude"], ["REV", "Revelation"],
];
const NAME = new Map(BOOKS);

const verses = [];
for (const line of readFileSync(inFile, "utf8").split(/\r?\n/)) {
  const m = /^(\w{3}) (\d+):(\d+) (.*)$/.exec(line);
  if (!m) continue;
  const text = m[4].trim();
  if (!text) continue;
  verses.push({ b: BOOKS.findIndex(([c]) => c === m[1]), c: +m[2], v: +m[3], t: text });
}

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "docs.json"),
  JSON.stringify({
    pack: "bible",
    title: "World English Bible",
    source: "World English Bible, public domain, from ebible.org (engwebp)",
    books: BOOKS.map(([, n]) => n),
    count: verses.length,
    verses,
  })
);
console.error(`kept ${verses.length} verses in ${new Set(verses.map((v) => v.b)).size} books; ${[...NAME.keys()].length} book names`);
