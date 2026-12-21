/// <reference lib="webworker" />
/** Runs ELK off the main thread. Message: { id, graph } -> { id, graph } | { id, error } */
import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkNode } from 'elkjs/lib/elk-api';

const elk = new ELK();

self.onmessage = async (ev: MessageEvent<{ id: number; graph: ElkNode }>) => {
  const { id, graph } = ev.data;
  const t0 = performance.now();
  try {
    const out = await elk.layout(graph);
    (self as unknown as Worker).postMessage({ id, graph: out, ms: performance.now() - t0 });
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, error: String((e as Error)?.message ?? e) });
  }
};
