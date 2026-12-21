/** ELK result -> render-ready DiagramLayout (absolute coordinates). */
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import type { LevelView } from '../model/types';
import { nodeId, portId, portLabelText, type ElkBuild } from './buildElkGraph';
import { G, type Measure } from './geometry';
import type { DEdge, DFrame, DiagramLayout, DNode, DPort } from './types';

export function extractLayout(level: LevelView, build: ElkBuild, laid: ElkNode, measure: Measure): DiagramLayout {
  const nodes: DNode[] = [];
  const ports: DPort[] = [];
  const frames: DFrame[] = [];
  const byId = new Map<string, ElkNode>();
  const absPos = new Map<string, { x: number; y: number }>();

  // with shapeCoords=ROOT every shape (node, port, label) has absolute coordinates
  const rootCoords = laid.layoutOptions?.['elk.json.shapeCoords'] === 'ROOT';
  const walk = (n: ElkNode, ox: number, oy: number) => {
    for (const c of n.children ?? []) {
      const x = rootCoords ? c.x ?? 0 : ox + (c.x ?? 0);
      const y = rootCoords ? c.y ?? 0 : oy + (c.y ?? 0);
      byId.set(c.id, c);
      absPos.set(c.id, { x, y });
      walk(c, x, y);
    }
  };
  walk(laid, 0, 0);

  const framesById = new Map(level.frames.map((f) => [f.id, f]));
  const depthOf = (id?: string): number => (id ? 1 + depthOf(framesById.get(id)?.parentId) : 0);
  for (const f of level.frames) {
    const id = nodeId.frame(f.id);
    const n = byId.get(id);
    const p = absPos.get(id);
    if (!n || !p) continue;
    let badge: string | undefined;
    if (f.genKind === 'for') badge = typeof f.count === 'number' ? `×${f.count}` : `×(${f.count ?? '?'})`;
    frames.push({
      id: f.id,
      label: f.label,
      header: f.header,
      branch: f.branch,
      inactive: f.inactive,
      genKind: f.genKind,
      badge,
      x: p.x,
      y: p.y,
      w: n.width ?? 0,
      h: n.height ?? 0,
      depth: depthOf(f.id),
      parentId: f.parentId,
    });
  }
  frames.sort((a, b) => a.depth - b.depth);

  const labelNets = build.labelNets;
  for (const m of build.nodes) {
    const n = byId.get(m.id);
    const pos = absPos.get(m.id);
    if (!n || !pos) continue;
    nodes.push({
      id: m.id,
      kind: m.kind,
      ref: m.ref,
      x: pos.x,
      y: pos.y,
      w: n.width ?? 0,
      h: n.height ?? 0,
      dir: m.dir,
      frameId: m.frameId,
      text: m.pinText,
      bundle: m.bundle,
      clockSource: m.clockSource,
    });
    const elkPorts = new Map((n.ports ?? []).map((ep) => [ep.id, ep]));
    for (const r of m.rows) {
      const ep = elkPorts.get(portId(m.id, r.key));
      if (!ep) continue;
      const px = (rootCoords ? 0 : pos.x) + (ep.x ?? 0);
      const py = (rootCoords ? 0 : pos.y) + (ep.y ?? 0);
      const cy = py + G.portSize / 2;
      const p = r.port;
      const dp: DPort = {
        id: ep.id,
        nodeId: m.id,
        name: r.name,
        ref: p?.name,
        dir: r.dir,
        side: r.side,
        x: r.side === 'W' ? px : px + G.portSize,
        y: cy,
        nets: r.nets,
        isBus: r.isBus,
        tie: p?.tie,
        bundle: r.bundle,
        group: r.group?.name,
        sep: r.sep,
        flag: build.flagPorts.has(ep.id) || undefined,
      };
      const lab = ep.labels?.[0];
      if (m.kind !== 'pin' && lab && p) {
        const text = m.kind === 'glue' ? lab.text ?? '' : portLabelText(p) ?? '';
        const width = m.kind !== 'glue' && p.isBus && p.widthLabel && !p.tie ? p.widthLabel : undefined;
        const w = lab.width ?? measure(lab.text ?? '', 'label');
        // ELK reserves the space; the label itself sits just above the wire, next to the port
        const lx = r.side === 'W' ? px - w - 2 : px + G.portSize + 2;
        dp.label = { text, width, x: lx, y: cy - G.labelH - 1, w, h: lab.height ?? G.labelH };
      }
      ports.push(dp);
    }
  }

  const netById = new Map(level.nets.map((n) => [n.id, n]));
  const edges: DEdge[] = [];
  const edgeCoordsRoot = laid.layoutOptions?.['elk.json.edgeCoords'] === 'ROOT';
  const collectEdges = (n: ElkNode) => {
    for (const e of (n.edges ?? []) as ElkExtendedEdge[]) {
      const nets = build.edgeNet.get(e.id);
      if (!nets?.length) continue;
      const off = edgeCoordsRoot || n.id === 'root' ? { x: 0, y: 0 } : absPos.get(n.id) ?? { x: 0, y: 0 };
      const paths: [number, number][][] = [];
      const junctions: [number, number][] = [];
      for (const s of e.sections ?? []) {
        const pts: [number, number][] = [[s.startPoint.x + off.x, s.startPoint.y + off.y]];
        for (const b of s.bendPoints ?? []) pts.push([b.x + off.x, b.y + off.y]);
        pts.push([s.endPoint.x + off.x, s.endPoint.y + off.y]);
        paths.push(pts);
      }
      for (const j of (e as ElkExtendedEdge & { junctionPoints?: { x: number; y: number }[] }).junctionPoints ?? [])
        junctions.push([j.x + off.x, j.y + off.y]);
      // a bundle port wired to a single port carries one net: drawn as an ordinary wire
      const bundle = e.id.startsWith('e:B:') && nets.length > 1;
      edges.push({
        id: e.id,
        net: nets[0],
        nets,
        bundle: bundle || undefined,
        isBus: bundle || nets.some((x) => !!netById.get(x)?.isBus),
        paths,
        junctions,
        src: e.sources[0],
        dst: e.targets[0],
      });
    }
    for (const c of n.children ?? []) collectEdges(c);
  };
  collectEdges(laid);

  const d: DiagramLayout = {
    path: level.path,
    width: laid.width ?? 0,
    height: laid.height ?? 0,
    nodes,
    ports,
    edges,
    frames,
    regions: [],
    labelNets: [...labelNets],
  };
  const special = new Set(build.nodes.filter((m) => m.kind === 'pin' && (m.rows[0]?.port?.isClock || m.rows[0]?.port?.isReset)).map((m) => m.id));
  stackUnwiredPins(d, special);
  for (const r of build.regions) {
    const n = byId.get(r.id);
    const p = absPos.get(r.id);
    if (!n || !p) continue;
    d.regions.push({ id: r.id, label: r.label, kind: r.kind, nodes: r.blocks.map(nodeId.block), x: p.x, y: p.y, w: n.width ?? 0, h: n.height ?? 0 });
  }
  return d;
}

const PAD = 20;
const PIN_GAP = 6;

/**
 * Clock / reset pins without any wire (label mode) are placed by ELK wherever their isolated node fits.
 * Stack them on top of their pin column, in order; shift the drawing down when there is no room.
 */
export function stackUnwiredPins(d: DiagramLayout, special: Set<string>): void {
  const wiredPorts = new Set<string>();
  for (const e of d.edges) {
    wiredPorts.add(e.src);
    wiredPorts.add(e.dst);
  }
  const portsOf = new Map<string, DPort[]>();
  for (const p of d.ports) {
    const l = portsOf.get(p.nodeId) ?? [];
    l.push(p);
    portsOf.set(p.nodeId, l);
  }
  const isFree = (n: DNode) => special.has(n.id) && (portsOf.get(n.id) ?? []).every((p) => !wiredPorts.has(p.id));
  let shift = 0;
  const moves: { n: DNode; y: number }[] = [];
  for (const input of [true, false]) {
    const column = d.nodes.filter((n) => n.kind === 'pin' && (n.dir === 'in' || n.dir === 'linkage') === input);
    const free = column.filter(isFree);
    if (!free.length) continue;
    // keep the clock-first source order (d.nodes follows the build order)
    const rest = column.filter((n) => !free.includes(n));
    const need = free.reduce((s, n) => s + n.h + PIN_GAP, 0);
    const restTop = rest.length ? Math.min(...rest.map((n) => n.y)) : Infinity;
    // room above the remaining pins (nothing else lives in a pin column)
    const room = restTop - PAD;
    if (room < need) shift = Math.max(shift, need - room);
    let y = PAD - (room < need ? need - room : 0);
    for (const n of free) {
      moves.push({ n, y });
      y += n.h + PIN_GAP;
    }
  }
  if (!moves.length) return;
  const moved = new Set(moves.map((m) => m.n.id));
  if (shift) translate(d, 0, shift, moved);
  for (const { n, y } of moves) {
    const dy = y + shift - n.y;
    n.y += dy;
    for (const p of portsOf.get(n.id) ?? []) p.y += dy;
  }
  d.height = Math.max(d.height, ...d.nodes.map((n) => n.y + n.h + PAD));
}

/** move everything (except the `skip` nodes and their ports) by dx, dy */
function translate(d: DiagramLayout, dx: number, dy: number, skip: Set<string>): void {
  for (const n of d.nodes) {
    if (skip.has(n.id)) continue;
    n.x += dx;
    n.y += dy;
  }
  for (const p of d.ports) {
    if (skip.has(p.nodeId)) continue;
    p.x += dx;
    p.y += dy;
    if (p.label) {
      p.label.x += dx;
      p.label.y += dy;
    }
  }
  for (const e of d.edges) {
    e.paths = e.paths.map((pts) => pts.map(([x, y]) => [x + dx, y + dy] as [number, number]));
    e.junctions = e.junctions.map(([x, y]) => [x + dx, y + dy]);
  }
  for (const f of d.frames) {
    f.x += dx;
    f.y += dy;
  }
  d.width += dx;
  d.height += dy;
}

export function regionRect(ns: { x: number; y: number; w: number; h: number }[]): { x: number; y: number; w: number; h: number } {
  const x0 = Math.min(...ns.map((n) => n.x)) - G.region.pad;
  const y0 = Math.min(...ns.map((n) => n.y)) - G.region.padTop;
  const x1 = Math.max(...ns.map((n) => n.x + n.w)) + G.region.pad;
  const y1 = Math.max(...ns.map((n) => n.y + n.h)) + G.region.pad;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
