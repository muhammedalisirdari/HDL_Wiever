/**
 * Manually moved nodes. The automatic (ELK) layout stays the base; moved nodes are placed at their
 * saved positions and only the wires touching them are re-routed with a simple orthogonal router
 * (shared vertical trunk per driver, U-turn around the nodes for backward wires). Generate frames
 * and interface regions are re-fitted to their members. Untouched objects keep their identity, so
 * the renderer only redraws what moved.
 */
import { G } from './geometry';
import { regionRect } from './extract';
import type { DEdge, DFrame, DiagramLayout, DNode, DPort } from './types';

export type Positions = Record<string, [number, number]>;

const STUB = 14;
const PAD = 20;

/** node id of an ELK port id (`b:u_regs#clk` -> `b:u_regs`) */
export const portNode = (portId: string) => portId.slice(0, portId.indexOf('#'));

export function applyManual(auto: DiagramLayout, pos: Positions | undefined): DiagramLayout {
  if (!pos) return auto;
  const delta = new Map<string, [number, number]>();
  for (const n of auto.nodes) {
    const p = pos[n.id];
    if (p && (p[0] !== n.x || p[1] !== n.y)) delta.set(n.id, [p[0] - n.x, p[1] - n.y]);
  }
  if (!delta.size) return auto;

  const nodes = auto.nodes.map((n): DNode => {
    const d = delta.get(n.id);
    return d ? { ...n, x: n.x + d[0], y: n.y + d[1] } : n;
  });
  const ports = auto.ports.map((p): DPort => {
    const d = delta.get(p.nodeId);
    if (!d) return p;
    return { ...p, x: p.x + d[0], y: p.y + d[1], label: p.label && { ...p.label, x: p.label.x + d[0], y: p.label.y + d[1] } };
  });
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const portById = new Map(ports.map((p) => [p.id, p]));

  // re-route every wire group (same driver port) that touches a moved node
  const groups = new Map<string, DEdge[]>();
  for (const e of auto.edges) {
    const l = groups.get(e.src) ?? [];
    l.push(e);
    groups.set(e.src, l);
  }
  const rerouted = new Map<string, DEdge>();
  for (const [src, list] of groups) {
    if (!list.some((e) => delta.has(portNode(e.src)) || delta.has(portNode(e.dst)))) continue;
    for (const e of routeGroup(src, list, portById, nodeById)) rerouted.set(e.id, e);
  }
  const edges = auto.edges.map((e) => rerouted.get(e.id) ?? e);

  // frames: fit to their (possibly moved) blocks and child frames, innermost first
  const touchedFrames = new Set<string>();
  for (const id of delta.keys()) {
    let f = nodeById.get(id)?.frameId;
    while (f) {
      touchedFrames.add(f);
      f = auto.frames.find((x) => x.id === f)?.parentId;
    }
  }
  const frameById = new Map<string, DFrame>(auto.frames.map((f) => [f.id, f]));
  for (const f of [...auto.frames].sort((a, b) => b.depth - a.depth)) {
    if (!touchedFrames.has(f.id)) continue;
    const kids: { x: number; y: number; w: number; h: number }[] = [
      ...nodes.filter((n) => n.frameId === f.id),
      ...[...frameById.values()].filter((c) => c.parentId === f.id),
    ];
    if (!kids.length) continue;
    const x0 = Math.min(...kids.map((k) => k.x)) - G.frame.pad;
    const y0 = Math.min(...kids.map((k) => k.y)) - G.frame.padTop;
    const x1 = Math.max(...kids.map((k) => k.x + k.w)) + G.frame.pad;
    const y1 = Math.max(...kids.map((k) => k.y + k.h)) + G.frame.pad;
    frameById.set(f.id, { ...f, x: x0, y: y0, w: Math.max(120, x1 - x0), h: Math.max(60, y1 - y0) });
  }
  const frames = auto.frames.map((f) => frameById.get(f.id)!);
  const regions = auto.regions.map((r) =>
    r.nodes.some((id) => delta.has(id)) ? { ...r, ...regionRect(r.nodes.map((id) => nodeById.get(id)!).filter(Boolean)) } : r,
  );

  let w = auto.width;
  let h = auto.height;
  for (const n of nodes) {
    w = Math.max(w, n.x + n.w + PAD);
    h = Math.max(h, n.y + n.h + PAD);
  }
  for (const f of frames) {
    w = Math.max(w, f.x + f.w + PAD);
    h = Math.max(h, f.y + f.h + PAD);
  }
  for (const e of rerouted.values())
    for (const pts of e.paths)
      for (const [x, y] of pts) {
        w = Math.max(w, x + PAD);
        h = Math.max(h, y + PAD);
      }
  return { ...auto, nodes, ports, edges, frames, regions, width: w, height: h };
}

/**
 * Route all wires of one driver port. Targets reachable to the right share a vertical trunk halfway
 * to the nearest target; the others turn around below (or above) both nodes.
 */
export function routeGroup(src: string, list: DEdge[], portById: Map<string, DPort>, nodeById: Map<string, DNode>): DEdge[] {
  const sp = portById.get(src);
  const sn = nodeById.get(portNode(src));
  if (!sp || !sn) return list;
  const out = sp.side === 'E' ? 1 : -1;
  const sx = sp.x;
  const sy = sp.y;
  const exitX = sx + out * STUB;
  const forward: { e: DEdge; tp: DPort }[] = [];
  const result = new Map<string, DEdge>();
  for (const e of list) {
    const tp = portById.get(e.dst);
    const tn = nodeById.get(portNode(e.dst));
    if (!tp || !tn) {
      result.set(e.id, e);
      continue;
    }
    const into = tp.side === 'W' ? -1 : 1; // direction from the port to the outside
    const entryX = tp.x + into * STUB;
    if (out === 1 && into === -1 && entryX >= exitX) {
      forward.push({ e, tp });
      continue;
    }
    if (out === -1 && into === 1 && entryX <= exitX) {
      forward.push({ e, tp });
      continue;
    }
    // U-turn: leave, go around below or above both nodes, come back in
    const below = Math.max(sn.y + sn.h, tn.y + tn.h) + STUB;
    const above = Math.min(sn.y, tn.y) - STUB;
    const yb = Math.abs(below - sy) + Math.abs(below - tp.y) <= Math.abs(above - sy) + Math.abs(above - tp.y) ? below : above;
    const path: [number, number][] = [
      [sx, sy],
      [exitX, sy],
      [exitX, yb],
      [entryX, yb],
      [entryX, tp.y],
      [tp.x, tp.y],
    ];
    result.set(e.id, { ...e, paths: [simplify(path)], junctions: [] });
  }
  if (forward.length) {
    const nearest = out === 1 ? Math.min(...forward.map((f) => f.tp.x)) : Math.max(...forward.map((f) => f.tp.x));
    const trunk = Math.round((sx + nearest) / 2);
    const ys = [sy, ...forward.map((f) => f.tp.y)];
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    for (const { e, tp } of forward) {
      const path: [number, number][] = [
        [sx, sy],
        [trunk, sy],
        [trunk, tp.y],
        [tp.x, tp.y],
      ];
      // a branch leaving the trunk between its ends is a T-junction
      const junctions: [number, number][] = forward.length > 1 && tp.y > lo && tp.y < hi ? [[trunk, tp.y]] : [];
      result.set(e.id, { ...e, paths: [simplify(path)], junctions });
    }
    if (forward.length > 1 && sy > lo && sy < hi) {
      const first = forward[0].e.id;
      const r = result.get(first)!;
      result.set(first, { ...r, junctions: [...r.junctions, [trunk, sy]] });
    }
  }
  return list.map((e) => result.get(e.id) ?? e);
}

/** drop repeated and collinear points */
function simplify(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      if ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1])) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/** clamp a dragged position so the node stays in the positive quadrant */
export const clampPos = (x: number, y: number): [number, number] => [Math.max(0, Math.round(x)), Math.max(0, Math.round(y))];
