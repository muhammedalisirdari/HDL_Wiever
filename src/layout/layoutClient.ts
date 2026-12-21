/**
 * Layout service: LevelView -> DiagramLayout. ELK runs in an inline Web Worker
 * (Blob URL, so it also works when the single-file build is opened from file://).
 * ELK is bundled only once, inside the worker.
 */
import type { ElkNode } from 'elkjs/lib/elk-api';
import type { LevelView } from '../model/types';
import { buildElkGraph } from './buildElkGraph';
import { extractLayout } from './extract';
import { withoutPlacementHints } from './hints';
import type { Measure } from './geometry';
import type { DiagramLayout, LayoutOptions } from './types';
import LayoutWorker from './layout.worker?worker&inline';

type Pending = { resolve: (g: { graph: ElkNode; ms: number }) => void; reject: (e: Error) => void };

let worker: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new LayoutWorker();
    worker.onmessage = (ev: MessageEvent<{ id: number; graph?: ElkNode; ms?: number; error?: string }>) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      pending.delete(ev.data.id);
      if (ev.data.error || !ev.data.graph) p.reject(new Error(ev.data.error ?? 'layout failed'));
      else p.resolve({ graph: ev.data.graph, ms: ev.data.ms ?? 0 });
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || 'layout worker error'));
      pending.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

async function runElk(graph: ElkNode): Promise<{ graph: ElkNode; ms: number }> {
  const w = getWorker();
  if (!w) throw new Error('Web Workers are not available in this browser');
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, graph });
  });
}

const cache = new Map<string, DiagramLayout>();

export async function layoutLevel(level: LevelView, opts: LayoutOptions, measure: Measure, cacheKey: string): Promise<DiagramLayout> {
  const key = `${cacheKey}|${level.path}|${JSON.stringify(opts)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const build = buildElkGraph(level, opts, measure);
  let res: { graph: ElkNode; ms: number };
  let relaxed: string | undefined;
  try {
    res = await runElk(build.graph);
  } catch (e) {
    // a placement hint ELK cannot honour must never leave the level empty: retry without the hints
    const plain = withoutPlacementHints(build.graph);
    if (!plain) throw e;
    relaxed = (e as Error).message;
    res = await runElk(plain);
  }
  const d = extractLayout(level, build, res.graph, measure);
  d.elkMs = res.ms;
  if (relaxed) d.relaxed = relaxed;
  d.options = { ...opts };
  cache.set(key, d);
  return d;
}

export function clearLayoutCache(): void {
  cache.clear();
}
