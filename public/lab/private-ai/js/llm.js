// Local model through WebLLM (MLC). The library is loaded only when the
// visitor asks for the model; the keyword mode never touches the network.
// The engine runs on the main thread on purpose: requests made from a Web
// Worker are recorded in the worker's own performance timeline, which the
// page's network meter can't see. Keeping it here keeps the meter honest.

export const WEBLLM_VERSION = "0.2.88";
const WEBLLM_URL = `https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@${WEBLLM_VERSION}/lib/index.js`;

// Sizes are the sum of the files in each Hugging Face repo plus the compiled
// WebGPU kernel (~7 MB), measured on 2026-12-03.
export const MODELS = [
  { id: "Qwen3.5-2B-q4f16_1-MLC", f32: "Qwen3.5-2B-q4f32_1-MLC", label: "Qwen3.5 2B", mb: 1090, gpuGb: 2.2, budget: 12, note: "faster, good for most questions" },
  { id: "Qwen3.5-4B-q4f16_1-MLC", f32: "Qwen3.5-4B-q4f32_1-MLC", label: "Qwen3.5 4B", mb: 2398, gpuGb: 3.9, budget: 10, note: "reads more carefully, slower" },
];

// Sent with every request. Thinking mode is off: the visible answer is the
// whole output, and a 2B model's hidden reasoning mostly costs time.
export const GENERATION = {
  temperature: 0,
  repetition_penalty: 1.1,
  max_tokens: 320,
  extra_body: { enable_thinking: false },
};

export async function probeWebGPU() {
  if (new URLSearchParams(location.search).has("nogpu")) return { ok: false, reason: "forced" };
  if (!("gpu" in navigator)) return { ok: false, reason: "no-api" };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { ok: false, reason: "no-adapter" };
    return { ok: true, f16: adapter.features.has("shader-f16") };
  } catch (e) {
    return { ok: false, reason: "error", detail: String(e && e.message ? e.message : e) };
  }
}

let webllm = null;

export async function loadModel(modelId, onProgress) {
  if (!webllm) webllm = await import(/* @vite-ignore */ WEBLLM_URL);
  return webllm.CreateMLCEngine(modelId, { initProgressCallback: onProgress });
}

// Qwen3.x emits an empty <think></think> block even with thinking off.
export function stripThinking(text) {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").replace(/^\s*(Answer:\s*)?/, "");
}
