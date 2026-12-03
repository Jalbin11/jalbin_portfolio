# Private evidence Q&A

A browser-only demo. A small language model runs in the visitor's tab through WebGPU and answers questions about a set of text messages. Answers cite message IDs, the citations are checked against the evidence set, every exchange goes into a SHA-256 hash chain, and a counter reports how many network requests the page makes once the model is loaded.

It is a public, safe-to-share version of the ideas in CaseFlow. Nothing here uses real client data.

## Run it

On the portfolio it's served as static files at `/lab/private-ai/` (the page lives in `public/lab/private-ai/`; this README and `tools/` stay out of the build).


```bash
npx serve public/lab/private-ai
```

Then open the printed localhost URL. Any static file server works; there is no build step. Web Crypto and WebGPU both need a secure context, which `localhost` counts as. Over plain `http` on a LAN address, the log falls back to a bundled SHA-256 and WebGPU is usually unavailable, so the page runs in keyword mode.

Add `?nogpu` to the URL to force keyword mode in a browser that has WebGPU.

## What's in the folder

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css` | The page. No web fonts, no analytics, no other third-party assets. |
| `js/app.js` | UI wiring, asking, rendering answers and the log. |
| `js/llm.js` | WebLLM loader, model list, prompt. |
| `js/evidence.js` | CSV parsing, column detection, BM25 search, context selection. |
| `js/citations.js` | Finds `[M-0042]`-style citations and checks each one. |
| `js/chain.js`, `js/sha256.js` | The hash-chained log. |
| `js/netmeter.js` | The network counter. |
| `data/synthetic-construction-delay.csv` | 300 invented text messages about a construction delay. |
| `tools/make-evidence.mjs` | Regenerates the CSV (`node lab/private-ai/tools/make-evidence.mjs`, writes into `public/lab/private-ai/data/`). Seeded, so output is stable. |
| `ping.txt` | Fetched by the "Test the counter" button. |

## Model choice

- **Runtime:** [WebLLM](https://github.com/mlc-ai/web-llm) `@mlc-ai/web-llm@0.2.88`, pinned, loaded from jsDelivr only when the visitor clicks "Load model".
- **Default model:** `Qwen3.5-2B-q4f16_1-MLC` (Apache 2.0). Download is **about 1,090 MB**: 1,082.6 MB of weights and tokenizer files from Hugging Face plus a 7.4 MB compiled WebGPU kernel. WebLLM lists it at about 2.2 GB of GPU memory.
- If the GPU lacks 16-bit float support, the matching `q4f32_1` build is used instead.
- Thinking mode is turned off (`enable_thinking: false`), temperature is 0 and a mild repetition penalty (1.1) stops the model from repeating a sentence with a new citation each time.

Why Qwen3.5 2B: I tried the same five questions on three models that fit in about a gigabyte.

| Model | Download | What happened |
| --- | --- | --- |
| Qwen2.5 1.5B Instruct | 886 MB | Often answered without citations, or cited the first ID in the list regardless of content. |
| Qwen3 1.7B | 991 MB | Cited more often, but sometimes the wrong message, and once malformed an ID (`M-085`). |
| Qwen3.5 2B | 1,090 MB | Cited the right message for most sentences (for example the May 1 "go ahead with Saturday crews" text, and all six April rain days). Still makes reasoning slips. |

I also tried Qwen3.5 0.8B (455 MB) as a lighter option for phones. It cited the same unrelated message for two different questions, so it isn't offered. Models of 3B and up answer better, but the download passes 1.7 GB, which is a lot to ask of someone visiting a web page.

Sizes were measured from the Hugging Face file listings on 2026-12-03. After the first load the files sit in the browser's Cache Storage and later loads read from disk.

## How an answer is produced

1. The question is matched against the messages with BM25 (light stemming, a small synonym list, and a boost for dates like "April 14").
2. The top 16 hits, plus the reply that follows each of the top 6, are sorted by time and sent to the model with a short system prompt. Each question is answered on its own; there is no chat history. Context is capped at about 9,000 characters to stay inside the model's 4,096-token window.
3. The model's output is scanned for message IDs (`[M-0042]`, `M-42`, `(M-0042)` and lists like `[M-1, M-2]` are all recognised). Each one is marked:
   - **found:** the message exists, the model was shown it, and the sentence shares words with it. Click to open it with its neighbours.
   - **weak:** the message exists and was shown, but the sentence shares fewer than a quarter of its content words with it. Dashed border.
   - **outside:** the message exists but wasn't among the messages the model was shown. Dashed border.
   - **missing:** no message has that ID. Struck through.

   The word-overlap check is simple on purpose. It catches a citation pointing at an unrelated message. It doesn't catch a sentence that uses the right message's words to say something the message doesn't say, so the answer still needs reading against the sources.
4. An answer with no citations gets a note saying nothing in it is backed by a message.

Without WebGPU, step 2 is skipped and the page lists the closest matching messages instead, clearly labelled as keyword search. The citation checks and the log work the same way.

## What's measured, and how

**Network counter.** `js/netmeter.js` subscribes to `PerformanceObserver({ type: "resource", buffered: true })`, which receives an entry for every fetch, XHR, script, stylesheet, image and font the page requests. The page marks a "ready" moment when the model finishes loading (or, in a browser without WebGPU, when the evidence is loaded). The big number is the count of entries that started after that mark. Requests before it are listed by host under "Before that".

Things done to keep that number honest:
- The engine runs on the main thread, not in a Web Worker, because a worker's requests go to the worker's own performance timeline and the page couldn't see them.
- The sample CSV is fetched at page load, so loading it later doesn't count.
- No web fonts (a late font request would show up) and the favicon is a `data:` URL.
- "Test the counter" fetches `ping.txt` with `cache: "no-store"` so a visitor can watch the count go up.

What it doesn't cover: requests made by browser extensions, the browser's own background traffic, and reads from Cache Storage (which aren't network requests). WebSocket traffic isn't recorded by Resource Timing, though the page opens none.

**Log.** Each entry stores `prev` (the previous entry's hash) and `hash = SHA-256(canonical JSON of {index, time, kind, data, prev})`. The first entry records the evidence file's SHA-256. The UI lets you:
- **Edit** an entry's answer text. Its stored hash no longer matches its contents and every later entry is marked as following a broken entry.
- **Recompute its hash**, the way someone hiding an edit would. Now the next entry's `prev` no longer matches, so the break moves down the chain. If you reseal everything, the head no longer matches the head recorded at the last append, which stands in for a copy kept somewhere the log's keeper can't edit.
- **Download** the log as JSON.

**Timing.** Each answer shows time to first word, total time, tokens and tokens per second, taken from `performance.now()` and the engine's usage report. The model load time is shown under the progress bar.

## Measured results

Test machine: Apple M3 Mac, macOS 14.6, Chromium 156 with WebGPU and shader-f16, home broadband. Sample evidence set. Measured 2026-12-03.

| Qwen3.5 2B | |
| --- | --- |
| Download | about 1,090 MB |
| Load, first visit (download + compile) | 41.0 s |
| Load, from cache | 1.9 s |
| First answer, time to first word | 3.4 s |
| First answer, total | 6.9 s (69 tokens, about 10 tokens/s) |
| Requests after the model loaded, across three answers | 0 |

The time to first word is mostly the model reading the roughly 1,500-token prompt (the question plus about 20 messages). Your numbers will depend on connection speed and GPU.

In keyword mode (`?nogpu`), answers take a few milliseconds and the counter also stayed at 0.

Browsers checked: Chromium 156 with WebGPU (full model path, desktop and 375 px wide), and WebKit 18.2 through Playwright at 390 px wide, which has no WebGPU and runs the keyword path with no script errors. The WebKit run stands in for Safari; a pass in Safari itself, desktop and iPhone, is still worth doing before linking the page.

## Privacy and data

- The sample set is synthetic. Every person, company and event in it is invented, and the first message says so.
- A visitor's own CSV is read with `FileReader` in the tab and never uploaded.
- The only third-party hosts the page contacts are jsDelivr (the WebLLM library), Hugging Face (model files) and raw.githubusercontent.com (the compiled kernel), and only after "Load model" is clicked.
