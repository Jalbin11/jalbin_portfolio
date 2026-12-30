# jacob.albinautomation.com

Jacob Albin's portfolio. Astro, static output, hosted on Cloudflare Pages (project `jacob-albin`).

```bash
npm install
npm run dev       # local dev server
npm run build     # outputs dist/
npm run deploy    # pre-deploy check, then build + wrangler pages deploy
npm run client -- <client> "Page title"   # new private prospect page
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
| `src/data/industries.ts` | Industry versions of the homepage (`/?for=construction`). |
| `src/pages/scope.astro` | `/scope/`: demo project scoper: free prototype, then setup + monthly. Sends nothing. |
| `src/data/rates.example.ts` | Placeholder numbers for `/scope/`. |
| `tools/new-client-page.mjs` | Makes a private prospect page under `public/p/`. |
| `tools/predeploy-check.mjs` | Runs before every deploy; stops if private files are missing. |

## Private intro links

Copy `src/data/intros.example.ts` to `src/data/intros.ts` (gitignored, since this repo is public), add an entry, run `npm run deploy`, then send `https://jacob.albinautomation.com/#to-<slug>`.

Notes are encrypted at build time with a key derived from the slug, so the deployed page holds only ciphertext. Pick slugs that are hard to guess (e.g. `acme-platform-k7`).

## Build someone a page the day you meet them

Private prospect pages live at `public/p/<client>-<code>/index.html`. `public/p/` is in `.git/info/exclude`, so the pages never reach this public repo, and `public/_headers` serves everything under `/p/` with `X-Robots-Tag: noindex`.

1. `npm run client -- acme "Bid tracker"` makes `public/p/acme-<7 random characters>/index.html`: a noindex shell in the site's colours with a "Prototype by Albin Automation" footer. It prints the live URL.
2. Build the prototype in that file (`npm run dev`, then open `/p/acme-…/`).
3. `npm run deploy` from the laptop checkout and send the URL.

The code is what keeps a page private: nothing links to it and nothing indexes it, but anyone with the URL can open it. Don't put anything on one that would hurt if the link were forwarded.

**Deploy only from the laptop checkout.** A deploy replaces the whole site, and only that checkout has `public/p/` and `src/data/intros.ts`. Deploying from a clone, a worktree or CI takes every private page and intro note offline. `tools/predeploy-check.mjs` runs before `npm run deploy`, warns if either is missing (or if a page lacks noindex, or git is tracking them), and asks before going on. Set `DEPLOY_ANYWAY=1` to skip the prompt.

## Industry versions of the homepage

`/?for=construction`, `/?for=legal`, `/?for=healthcare`, `/?for=logistics`. The headline stays; the line above it, the paragraph beside it and a three-item "what I could build" strip change, and "Get in touch" becomes "Scope a project". The legal version opens the hero demo on the Enron email set and leads with CaseFlow. Unknown values show the normal page. Add or edit versions in `src/data/industries.ts`, and keep them generic: anything about one client goes in `public/p/`.

## Project scoper

`/scope/` (noindex, also `/scope/?for=<industry>`) asks for project type, goals, rough size and timing, and shows a starting scope, what the client needs to put in, and a price: the prototype is free, then a one-time setup (half to start, half once it's live and working) and a monthly fee for hosting, fixes and small changes, cancellable after 3 months. Size adds fixed amounts, so the breakdown is visible. Nothing is sent; "Copy summary" puts a text version on the clipboard. Prices live in `src/data/rates.example.ts`; a gitignored `src/data/rates.ts` overrides it if you want to try numbers without committing them.
