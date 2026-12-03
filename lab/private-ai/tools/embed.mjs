// Splits a pack into passages and embeds them with the same model the page
// uses for queries, so query and passage vectors live in the same space.
//
//   node embed.mjs <pack dir>
//
// Writes passages.json and vectors.bin (int8, unit-normalised, 384 dims)
// next to docs.json.

import { pipeline } from "@huggingface/transformers";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const EMBED_MODEL = "Xenova/bge-small-en-v1.5";
export const DIMS = 384;

const dir = process.argv[2];
const pack = JSON.parse(readFileSync(join(dir, "docs.json"), "utf8"));
const passages = [];

if (pack.pack === "enron") {
  // Up to four ~700-character windows per email, cut at paragraph or sentence breaks.
  for (const d of pack.docs) {
    const body = d.body;
    let start = 0;
    let n = 0;
    while (start < body.length && n < 4) {
      let end = Math.min(body.length, start + 700);
      if (end < body.length) {
        const para = body.lastIndexOf("\n\n", end);
        const sent = body.lastIndexOf(". ", end);
        const cut = para > start + 300 ? para : sent > start + 300 ? sent + 1 : end;
        end = cut;
      }
      const text = body.slice(start, end).trim();
      if (text.length > 40) {
        passages.push({ doc: d.id, s: start, e: end, embed: `${d.subject}\n${text}` });
        n++;
      }
      start = end;
    }
  }
} else if (pack.pack === "bible") {
  // Three-verse windows inside a chapter. Verse-level precision comes later,
  // when the model reads the passage and quotes the verse it relies on.
  const V = pack.verses;
  let i = 0;
  while (i < V.length) {
    const j0 = i;
    let j = i;
    while (j < V.length && j < i + 3 && V[j].b === V[i].b && V[j].c === V[i].c) j++;
    const book = pack.books[V[i].b];
    passages.push({ from: j0, to: j - 1, embed: `${book} ${V[i].c}: ` + V.slice(j0, j).map((v) => v.t).join(" ") });
    i = j;
  }
}

console.error(`${passages.length} passages; loading ${EMBED_MODEL}`);
const embed = await pipeline("feature-extraction", EMBED_MODEL, { dtype: "q8" });
const out = new Int8Array(passages.length * DIMS);
const B = 32;
const t0 = Date.now();
for (let i = 0; i < passages.length; i += B) {
  const batch = passages.slice(i, i + B).map((p) => p.embed);
  const res = await embed(batch, { pooling: "cls", normalize: true });
  const data = res.data;
  for (let k = 0; k < batch.length; k++) {
    for (let d = 0; d < DIMS; d++) {
      out[(i + k) * DIMS + d] = Math.max(-127, Math.min(127, Math.round(data[k * DIMS + d] * 127)));
    }
  }
  if ((i / B) % 20 === 0) console.error(`${i + batch.length}/${passages.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
writeFileSync(join(dir, "vectors.bin"), Buffer.from(out.buffer));
writeFileSync(
  join(dir, "passages.json"),
  JSON.stringify({ model: EMBED_MODEL, dims: DIMS, passages: passages.map(({ embed, ...p }) => p) })
);
console.error(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
