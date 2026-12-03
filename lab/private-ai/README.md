# Private case builder

A browser-only demo. Pick a document set (Enron email, the Bible, or your own file) and say what you're trying to establish. A language model running in the tab through WebGPU searches every passage, reads the strongest sources one at a time, quotes them word for word and writes up the case. Code checks every quote against its source and every citation against the set. Everything is logged in a SHA-256 hash chain, and a counter shows how many network requests the page makes once it has loaded.

It's a public version of the ideas in CaseFlow, running on public data.

## Run it

```bash
npx serve public/lab/private-ai
```

The page lives in `public/lab/private-ai/`; this README and `tools/` stay out of the build. Open the printed localhost URL. There's no build step; any static server works. In the portfolio site the same folder is served from `public/lab/private-ai/`, and the "← Jacob Albin" link goes to `/`.

`?nogpu` forces search-only mode in a browser that has WebGPU.

## Where data goes

- There's no server for this page beyond static files. Questions, answers and a visitor's own file are processed in the tab and never uploaded.
- Network use is limited to downloads: the page, the document set (4.5 MB Enron, 9.3 MB Bible), the search model (34 MB) and the language model (1.1 GB or 2.4 GB). They're cached after the first visit.
- `index.html` sets a Content-Security-Policy that lets the page connect only to itself, `cdn.jsdelivr.net`, `huggingface.co` and its file hosts (`*.huggingface.co`, `*.hf.co`), and `raw.githubusercontent.com`. The browser blocks any request to another host. `blob:` and `'wasm-unsafe-eval'` are allowed for scripts because ONNX Runtime and WebLLM load their WebAssembly that way; `eval` of strings is blocked. (Playwright's own injected `eval` was refused during testing, which is how I know.)
- Limits: those hosts see the visitor's IP and which files were fetched. Browser extensions can read any page.

## How a case is built

The model only does narrow jobs that a 2B model handles reliably. Code does the rest.

1. **Plan** (model, JSON): three short search queries for and against the claim.
2. **Search** (code): each query is embedded in the tab with BGE small and scored against every passage vector, a full scan with no approximation. That's merged with BM25 keyword ranking by reciprocal rank fusion. Results from all queries are merged per source. On the M3 test machine this takes about 100 ms for 4 queries over 10,768 passages.
3. **Read** (model, JSON, one source at a time): for each of the top 12 sources (10 with the 4B model), copy the most important words verbatim, *then* judge the stance (supports, against, related, unrelated) and summarise in one line. Asking for the quote before the judgement made the 2B model far less likely to dismiss relevant sources.
4. **Check** (code): each quote is matched against the source text. An exact match (ignoring case, curly quotes and spacing) is kept. If at least 85% of the words match, it's kept and marked "close to source wording". Anything else is set aside as not in the source and left out of the case. For the Bible, the verse reference is worked out from where the quote appears in the passage, so a finding can't point at a verse that doesn't contain it.
5. **Write** (model, streamed): four to six sentences from the verified findings only, citing each one. The prompt's example citation is the first real finding, because a fixed example like "John 3:16" got copied and extended into made-up references.
6. **Check citations** (code): every citation in the write-up is parsed and marked:
   - **found:** exists, was among the findings, and the sentence shares words with it
   - **weak:** exists and was a finding, but the sentence shares under a quarter of its content words (dashed)
   - **outside:** exists but wasn't among the findings (dashed)
   - **missing:** no such email, or a book or verse that doesn't exist. Struck through, Berean-style.

"Quick answer" skips steps 1, 3 and 4: it gives the model the top 10 sources and asks for a cited answer. "Search only" runs step 2 and shows the passages; nothing is written by a model, and it's the mode used when WebGPU isn't available.

## Where the evidence sits

Every case and search ends with a strip chart (`js/spread.js`, plain SVG, no library):
- **Bible:** x runs from Genesis 1:1 to Revelation 22:21, with one band per book whose width is the book's verse count. Bars show where the search candidates came from, and dots mark the quotes used in the case (green supports, red points the other way, grey is context). A close-up row below gives each book that has matches an equal-width segment, so short letters like Galatians aren't squeezed, and places each dot by its verse position within the book.
- **Enron and dated files:** the same chart as a timeline, one bar per month.

Dots are keyboard-focusable and open their source.

## Document sets

| Set | Source | Size | Built by |
| --- | --- | --- | --- |
| Enron email | Enron corpus released by FERC in 2003, via `huggingface.co/datasets/corbt/enron-emails` | 2,339 emails, 4,531 passages, 4.5 MB | `tools/build-enron.mjs` |
| Bible | World English Bible (public domain), `ebible.org` `engwebp_vpl.zip` | 31,098 verses, 10,768 three-verse passages, 9.3 MB | `tools/build-bible.mjs` |
| Your file | CSV (one entry per row) or text (one per paragraph), up to 3,000 entries | indexed in the tab | `FilePack` in `js/packs.js` |

**Enron selection.** From 517,401 emails: dedupe, keep June 2000 to January 2002, keep only mail sent from `@enron.com` to 25 or fewer recipients, drop newsletters and digests, and drop anything matching a personal-topic filter (family, medical, dating and similar). Then score each email by term matches. Specific terms (Raptor, LJM, Chewco, Fastow, Watkins, Death Star and others) count 3 and general ones (FERC, Dynegy, downgrade and others) count 1. The 839 on-topic emails (score 3 or more) are kept with 1,500 randomly sampled ordinary business emails, so the model has to find the story. Quoted reply chains and Lotus Notes routing lines are stripped, phone and SSN-like numbers are masked, and bodies are capped at 2,500 characters.

**Embeddings.** `tools/embed.mjs` embeds passages with `Xenova/bge-small-en-v1.5` (q8 ONNX, CLS pooling, normalised) using transformers.js in Node. It stores them as int8 (×127) in `vectors.bin`, with `passages.json` mapping each row to a source. Queries are embedded in the browser by the same model with BGE's query prefix. Enron took 110 s and the Bible 132 s on the M3.

To rebuild:

```bash
cd lab/private-ai/tools && npm i hyparquet@1.8.0 hyparquet-compressors@1.0.0 @huggingface/transformers@4.3.2
node build-enron.mjs <dir with part0..2.parquet> ../../../public/lab/private-ai/data/enron && node embed.mjs ../../../public/lab/private-ai/data/enron
node build-bible.mjs <engwebp_vpl.txt> ../../../public/lab/private-ai/data/bible && node embed.mjs ../../../public/lab/private-ai/data/bible
```

## Models

| | Download | GPU memory | Sources read per case |
| --- | --- | --- | --- |
| Qwen3.5 2B (`Qwen3.5-2B-q4f16_1-MLC`), default | 1,090 MB | about 2.2 GB | 12 |
| Qwen3.5 4B (`Qwen3.5-4B-q4f16_1-MLC`) | 2,398 MB | about 3.9 GB | 10 |
| BGE small en v1.5 (search) | 34 MB | runs on WebAssembly | |

The language model runs through WebLLM `0.2.88` and the search model through transformers.js `4.3.2`, both pinned and loaded from jsDelivr. Thinking mode is off, temperature is 0 and the repetition penalty is 1.1. The `q4f32_1` builds are used when the GPU lacks 16-bit floats. Sizes come from the Hugging Face file listings on 2026-12-03. The 4B option hasn't been timed yet.

Earlier versions tried Qwen2.5 1.5B, Qwen3 1.7B and Qwen3.5 0.8B. All three cited the wrong messages too often to be useful.

## What's measured

- **Network counter:** `PerformanceObserver` on `resource` entries. The page marks a "ready" moment when the document set loads, and again when the language model loads. The big number is requests started after the latest mark. Earlier requests are listed by host. The engine runs on the main thread, since requests made from a Web Worker wouldn't appear in the page's timeline. There are no web fonts, and the favicon is a `data:` URL. "Test the counter" fetches `ping.txt` to show the count moving.
- **Log:** each entry stores `prev` and `hash = SHA-256(canonical JSON of {index, time, kind, data, prev})`. The first entry records the SHA-256 of the document set. Editing an entry breaks the chain at that entry. "Recompute its hash" moves the break to the next entry, and resealing everything still differs from the head recorded at the last append.
- **Timing:** shown on each result, from `performance.now()`.

## Measured results

Apple M3 Mac, macOS 14.6, Chromium 156 with WebGPU, home broadband, 2026-12-03.

| | |
| --- | --- |
| Qwen3.5 2B download and first load | 41 s |
| Qwen3.5 2B load from cache | 2.4 s |
| Document set + search model, first load (WebKit, cold) | 12 s |
| Document set, cached | 0.4 to 0.7 s |
| Search, all passages, one query | 30 ms (Bible), 70 ms (Enron) |
| Enron case: "Raptor deals used to keep investment losses off the books" | 76 s; 12 read, 12 quotes verified, 0 set aside |
| Bible case: "salvation by grace through faith, not works" | 58 s; 12 read, 12 quotes verified; write-up 6 citations, 5 found, 1 weak |
| Requests after loading, across all of the above | 0 |

Per source, reading takes 3 to 6 seconds with the 2B model.

Example findings it produced, all verified against the source:
- E-00736 (2000-12-12): "Enron's Catalytica investment is part of the raptor structure so that the impact is on raptor capacity rather than earnings."
- E-02294 (2002-01-16, the text of Sherron Watkins' letter): "We have recognized over $550 million of fair value gains on stocks via our swaps with Raptor."
- Ephesians 2:8: "for by grace you have been saved through faith, and that not of yourselves; it is the gift of God,"

Known weaknesses: the 2B model sometimes labels a source's stance wrongly (it called Romans 11:6 "against"), and its write-ups can overstate. Every quote and citation is checked, but the reasoning that connects them isn't, which is why the sources are one click away.

## Browsers checked

- Chromium 156 with WebGPU: every mode on both sets, desktop width.
- WebKit 18.2 through Playwright at 390 px wide (stands in for Safari without WebGPU): search on both sets, the fake reference struck, sources open, CSP active with no errors, counter at 0, no horizontal scroll.
- Not yet checked: Safari itself with WebGPU (Safari 26), and iPhone.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css` | The page, with the Content-Security-Policy |
| `js/app.js` | UI wiring |
| `js/casebuilder.js` | Plan, search, read, check, write |
| `js/packs.js` | Loading sets, citation formats, quote checking, showing sources |
| `js/search.js` | Vector scan + BM25 + fusion |
| `js/spread.js` | "Where the evidence sits" chart |
| `js/embed.js` | Search model in the browser |
| `js/llm.js` | WebLLM loader and model list |
| `js/citations.js` | Citation parsing and checks |
| `js/chain.js`, `js/sha256.js` | Hash-chained log |
| `js/netmeter.js` | Network counter |
| `js/evidence.js` | CSV parsing and tokenizer |
| `data/enron`, `data/bible` | `docs.json`, `passages.json`, `vectors.bin` |
| `tools/` | Build scripts for the sets and embeddings |
