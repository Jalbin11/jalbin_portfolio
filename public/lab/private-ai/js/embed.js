// Sentence embeddings in the browser with transformers.js (ONNX Runtime on
// WebAssembly). Same model and quantisation as tools/embed.mjs, so query
// vectors match the precomputed passage vectors.

export const TRANSFORMERS_VERSION = "4.3.2";
const URL_TF = `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${TRANSFORMERS_VERSION}/dist/transformers.min.js`;
export const EMBED_MODEL = "Xenova/bge-small-en-v1.5";
export const EMBED_MB = 34;
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

let extractor = null;
let loading = null;

export function loadEmbedder(onProgress) {
  if (extractor) return Promise.resolve();
  if (!loading) {
    loading = (async () => {
      const tf = await import(/* @vite-ignore */ URL_TF);
      tf.env.allowLocalModels = false;
      extractor = await tf.pipeline("feature-extraction", EMBED_MODEL, {
        dtype: "q8",
        device: "wasm",
        progress_callback: onProgress,
      });
    })();
  }
  return loading;
}

export async function embedQuery(text) {
  const out = await extractor([QUERY_PREFIX + text], { pooling: "cls", normalize: true });
  return Float32Array.from(out.data);
}

// For embedding the visitor's own file. Returns int8 rows like the packs.
export async function embedPassages(texts, into, dims, onProgress, signal) {
  const B = 16;
  for (let i = 0; i < texts.length; i += B) {
    if (signal?.aborted) throw new Error("Stopped");
    const out = await extractor(texts.slice(i, i + B), { pooling: "cls", normalize: true });
    const n = Math.min(B, texts.length - i);
    for (let k = 0; k < n; k++)
      for (let d = 0; d < dims; d++)
        into[(i + k) * dims + d] = Math.max(-127, Math.min(127, Math.round(out.data[k * dims + d] * 127)));
    onProgress?.(Math.min(texts.length, i + B), texts.length);
  }
}
