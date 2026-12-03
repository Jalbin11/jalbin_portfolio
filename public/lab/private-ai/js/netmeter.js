// Network meter built on the Resource Timing API.
// Every fetch, XHR, script, stylesheet, image or font the page loads produces a
// PerformanceResourceTiming entry. We record them all and split the list at the
// moment the page says it is "ready" (model loaded, or evidence loaded when no
// model can run). The number shown is entries whose startTime is after that mark.

const entries = [];
const listeners = new Set();
let readyAt = null;
let readyLabel = "";

export function startMeter() {
  try {
    performance.setResourceTimingBufferSize(20000);
  } catch {}
  if (typeof PerformanceObserver === "undefined") return false;
  const po = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) record(e);
    notify();
  });
  try {
    po.observe({ type: "resource", buffered: true });
  } catch {
    po.observe({ entryTypes: ["resource"] });
    for (const e of performance.getEntriesByType("resource")) record(e);
  }
  return true;
}

function record(e) {
  let host = "";
  try {
    host = new URL(e.name).host;
  } catch {}
  entries.push({
    url: e.name,
    host,
    start: e.startTime,
    type: e.initiatorType,
    bytes: e.transferSize || 0,
  });
}

export function markReady(label) {
  readyAt = performance.now();
  readyLabel = label;
  try {
    performance.mark("private-ai:ready");
  } catch {}
  notify();
}

export function snapshot() {
  const before = [];
  const after = [];
  for (const e of entries) {
    if (readyAt !== null && e.start >= readyAt) after.push(e);
    else before.push(e);
  }
  return { readyAt, readyLabel, before, after };
}

export function onChange(fn) {
  listeners.add(fn);
  fn(snapshot());
  return () => listeners.delete(fn);
}

function notify() {
  const s = snapshot();
  for (const fn of listeners) fn(s);
}
