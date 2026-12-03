# jacob.albinautomation.com

Jacob Albin's portfolio. Astro, static output, hosted on Cloudflare Pages (project `jacob-albin`).

```bash
npm install
npm run dev       # local dev server
npm run build     # outputs dist/
npm run deploy    # build + wrangler pages deploy
```

## What's where

| Path | What it is |
| --- | --- |
| `src/pages/index.astro` | The whole site: one page, no nav bar or footer. |
| `src/scripts/wall.ts` | The hero: the whole Bible as a skyline, quote checking, citation wires, hash chain, tamper test. |
| `src/scripts/biblesearch.js` | Verse search and quote alignment (exact, misquoted, not found). Test with `node tools/test-quotes.mjs`. |
| `public/data/bible-web.json` | World English Bible (public domain), built by `tools/build-hero-bible.mjs`. |
| `src/styles/site.css` | Tokens and styles. Dark mode follows the visitor's system. |
| `public/lab/private-ai/` | Browser-only evidence Q&A demo with a local model (see `lab/private-ai/README.md`). |
| `src/data/intros.example.ts` | Shape of the private intro links. |

## Private intro links

Copy `src/data/intros.example.ts` to `src/data/intros.ts` (gitignored, since this repo is public), add an entry, run `npm run deploy`, then send `https://jacob.albinautomation.com/#to-<slug>`.

Notes are encrypted at build time with a key derived from the slug, so the deployed page holds only ciphertext. Pick slugs that are hard to guess (e.g. `acme-platform-k7`).
