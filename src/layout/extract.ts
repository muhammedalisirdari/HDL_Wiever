/** ELK result -> render-ready DiagramLayout (absolute coordinates). */
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import type { BlockPort, LevelView } from '../model/types';
import { nodeId, portId, portLabelText, sideOf, type ElkBuild } from './buildElkGraph';
import { G, type Measure } from './geometry';
import type { DEdge, DFrame, DiagramLayout, DNode, DPort, Side } from './types';

export function extractLayout(level: LevelView, build: ElkBuild, laid: ElkNode, measure: Measure): DiagramLayout {
  const nodes: DNode[] = [];
  const ports: DPort[] = [];
  const frames: DFrame[] = [];
  const byId = new Map<string, ElkNode>();
  const absPos = new Map<string, { x: number; y: number }>();

  // with shapeCoords=ROOT every shape (node, port, label) has absolute coordinates
  const rootCoords = laid.layoutOptions?.['elk.json.shapeCoords'] === 'ROOT';
  const walk = (n: ElkNode, ox: number, oy: number, rootCoords: boolean) => {
    for (const c of n.children ?? []) {
      const x = rootCoords ? c.x ?? 0 : ox + (c.x ?? 0);
      const y = rootCoords ? c.y ?? 0 : oy + (c.y ?? 0);
      byId.set(c.id, c);
      absPos.set(c.id, { x, y });
      walk(c, x, y, rootCoords);
    }
  };
  walk(laid, 0, 0, rootCoords);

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
    });
  }
  frames.sort((a, b) => a.depth - b.depth);

  const addPorts = (nid: string, list: { p: BlockPort; side: Side }[], withLabels: boolean) => {
    const n = byId.get(nid);
    const pos = absPos.get(nid);
    if (!n || !pos) return;
    const elkPorts = new Map((n.ports ?? []).map((ep) => [ep.id, ep]));
    for (const { p, side } of list) {
      const ep = elkPorts.get(portId(nid, p.name));
      if (!ep) continue;
      const px = (rootCoords ? 0 : pos.x) + (ep.x ?? 0);
      const py = (rootCoords ? 0 : pos.y) + (ep.y ?? 0);
      const cy = py + G.portSize / 2;
      const dp: DPort = {
        id: ep.id,
        nodeId: nid,
        name: p.name,
        dir: p.dir,
        side,
        x: side === 'W' ? px : px + G.portSize,
        y: cy,
        nets: p.nets,
        isBus: p.isBus,
        tie: p.tie,
      };
      const lab = ep.labels?.[0];
      if (withLabels && lab) {
        const text = portLabelText(p) ?? '';
        const width = p.isBus && p.widthLabel && !p.tie ? p.widthLabel : undefined;
        const w = lab.width ?? measure(lab.text ?? '', 'label');
        // ELK reserves the space; the label itself sits just above the wire, next to the port
        const lx = side === 'W' ? px - w - 2 : px + G.portSize + 2;
        dp.label = { text, width, x: lx, y: cy - G.labelH - 1, w, h: lab.height ?? G.labelH };
      }
      ports.push(dp);
    }
  };

  for (const p of level.ports) {
    const id = nodeId.pin(p.name);
    const n = byId.get(id);
    const pos = absPos.get(id);
    if (!n || !pos) continue;
    nodes.push({ id, kind: 'pin', ref: p.name, x: pos.x, y: pos.y, w: n.width ?? 0, h: n.height ?? 0, dir: p.dir });
    addPorts(id, [{ p, side: p.dir === 'in' || p.dir === 'linkage' ? 'E' : 'W' }], false);
  }
  for (const b of level.blocks) {
    const id = nodeId.block(b.id);
    const n = byId.get(id);
    const pos = absPos.get(id);
    if (!n || !pos) continue;
    nodes.push({
      id,
      kind: b.kind === 'glue' ? 'glue' : 'block',
      ref: b.id,
      x: pos.x,
      y: pos.y,
      w: n.width ?? 0,
      h: n.height ?? 0,
      frameId: b.frameId,
    });
    addPorts(id, b.ports.map((p) => ({ p, side: sideOf(p.dir) })), b.kind !== 'glue');
  }

  const netById = new Map(level.nets.map((n) => [n.id, n]));
  const edges: DEdge[] = [];
  const edgeCoordsRoot = laid.layoutOptions?.['elk.json.edgeCoords'] === 'ROOT';
  const collectEdges = (n: ElkNode) => {
    for (const e of (n.edges ?? []) as ElkExtendedEdge[]) {
      const net = build.edgeNet.get(e.id);
      if (!net) continue;
      const off = edgeCoordsRoot ? { x: 0, y: 0 } : n.id === 'root' ? { x: 0, y: 0 } : absPos.get(n.id) ?? { x: 0, y: 0 };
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
      edges.push({ id: e.id, net, isBus: !!netById.get(net)?.isBus, paths, junctions });
    }
    for (const c of n.children ?? []) collectEdges(c);
  };
  collectEdges(laid);

  return { path: level.path, width: laid.width ?? 0, height: laid.height ?? 0, nodes, ports, edges, frames };
}
