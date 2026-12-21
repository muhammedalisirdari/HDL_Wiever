/**
 * LevelView -> ELK graph (layered, left-to-right).
 * Blocks get fixed port positions (inputs west, outputs/inouts east, source order) so the
 * renderer can draw port rows exactly; generate frames become compound nodes; the level's
 * own entity ports become pin nodes constrained to the first / last layer.
 */
import type { ElkExtendedEdge, ElkLabel, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import type { BlockNode, BlockPort, GenericValue, LevelView, PortDir } from '../model/types';
import { G, type Measure } from './geometry';
import type { LayoutOptions, Side } from './types';

export const BOUNDARY = '@boundary';

export const nodeId = {
  block: (id: string) => `b:${id}`,
  pin: (name: string) => `p:${name}`,
  frame: (id: string) => `f:${id}`,
};
export const portId = (node: string, port: string) => `${node}#${port}`;

export const sideOf = (dir: PortDir): Side => (dir === 'in' || dir === 'linkage' ? 'W' : 'E');
const elkSide = (s: Side) => (s === 'W' ? 'WEST' : 'EAST');

export function truncate(s: string, n = G.maxLabelChars): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/** text shown next to a block port (outside the block): the connected expression(s) or the tie value */
export function portLabelText(p: BlockPort): string | undefined {
  if (p.tie) return p.tie.kind === 'unconnected' ? (p.default !== undefined ? p.default : undefined) : p.tie.text;
  const t = p.actuals.join(', ');
  return t ? truncate(t) : undefined;
}

/** title shown on a glue block: its label, or a short form of the statement */
export function glueTitle(b: BlockNode): string {
  if (b.label) return b.label;
  if (b.entity === 'assign' && b.text) return truncate(b.text, 28);
  return b.entity;
}

export interface GenericRow {
  text: string;
  isDefault: boolean;
  missing?: boolean;
}

/** generic lines drawn inside an instance block for the given mode (shared by layout and render) */
export function genericRows(b: BlockNode, mode: LayoutOptions['generics'] = 'off'): GenericRow[] {
  if (b.kind === 'glue' || mode === 'off') return [];
  const list: GenericValue[] = mode === 'all' ? b.generics : b.generics.filter((g) => !g.isDefault);
  return list.map((g) => ({
    text: truncate(`${g.name} = ${g.missing ? '?' : g.text}`, G.generic.maxChars),
    isDefault: g.isDefault,
    missing: g.missing,
  }));
}

/** height of the generic section (0 when there are no rows) */
export const genericsHeight = (rows: number) => (rows ? G.generic.padTop + rows * G.generic.pitch + G.generic.padBottom : 0);

export interface BlockGeometry {
  w: number;
  h: number;
  /** generic rows and the y (relative to node top) where the port rows start */
  generics: GenericRow[];
  portsTop: number;
  west: BlockPort[];
  east: BlockPort[];
  /** y of the center of port row i (relative to node top) */
  rowY: (i: number) => number;
}

export function blockGeometry(b: BlockNode, measure: Measure, mode?: LayoutOptions['generics']): BlockGeometry {
  const glue = b.kind === 'glue';
  const west = b.ports.filter((p) => sideOf(p.dir) === 'W');
  const east = b.ports.filter((p) => sideOf(p.dir) === 'E');
  const role = glue ? 'glue' : 'port';
  const maxW = (ps: BlockPort[]) => ps.reduce((m, p) => Math.max(m, measure(p.name, role)), 0);
  const rows = Math.max(west.length, east.length, glue ? 1 : 1);
  if (glue) {
    const title = glueTitle(b);
    const w = Math.max(G.glue.minW, measure(title, 'glue') + 2 * G.padX, maxW(west) + maxW(east) + 16 + 2 * 4);
    const h = G.glue.headerH + rows * G.glue.pitch + G.glue.padBottom;
    return { w, h, west, east, generics: [], portsTop: G.glue.headerH, rowY: (i) => G.glue.headerH + i * G.glue.pitch + G.glue.pitch / 2 };
  }
  const generics = genericRows(b, mode);
  const genW = generics.reduce((m, g) => Math.max(m, measure(g.text, 'generic')), 0) + 2 * G.padX;
  const portsTop = G.headerH + genericsHeight(generics.length);
  const sub = b.arch ? `${b.entity} (${b.arch})` : b.entity;
  const titleW = Math.max(measure(b.label, 'title'), measure(sub, 'sub')) + 2 * G.padX;
  const portsW = maxW(west) + maxW(east) + G.innerGap + 2 * G.padX;
  const w = Math.max(G.minBlockW, titleW, portsW, genW);
  const h = portsTop + rows * G.pitch + G.padBottom;
  return { w, h, west, east, generics, portsTop, rowY: (i) => portsTop + i * G.pitch + G.pitch / 2 };
}

export function pinGeometry(p: BlockPort, measure: Measure): { w: number; h: number } {
  const text = p.isBus && p.widthLabel ? `${p.name} ${p.widthLabel}` : p.name;
  return { w: measure(text, 'pin') + 2 * G.pin.padX + G.pin.tip, h: G.pin.h };
}

const ROOT_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.json.shapeCoords': 'ROOT',
  'elk.json.edgeCoords': 'ROOT',
  'elk.layered.mergeEdges': 'true',
  'elk.layered.unnecessaryBendpoints': 'true',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  'elk.layered.thoroughness': '7',
  'elk.spacing.nodeNode': '26',
  'elk.layered.spacing.nodeNodeBetweenLayers': '56',
  'elk.layered.spacing.edgeNodeBetweenLayers': '14',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '7',
  'elk.spacing.edgeEdge': '7',
  'elk.spacing.edgeNode': '12',
  'elk.spacing.portPort': '4',
  'elk.spacing.labelPortHorizontal': '3',
  'elk.spacing.labelPortVertical': '1',
  'elk.spacing.componentComponent': '40',
  'elk.padding': '[top=20,left=20,bottom=20,right=20]',
};

/** above this many nodes, trade source-order stability for speed (model order costs ~5x on 200 blocks) */
export const LARGE_GRAPH = 80;
const LARGE_GRAPH_OPTIONS: Record<string, string> = {
  'elk.layered.considerModelOrder.strategy': 'NONE',
  'elk.layered.crossingMinimization.greedySwitch.type': 'OFF',
  'elk.layered.thoroughness': '3',
};

/** when the longest driver->load chain spans more layers than this, wrap the diagram into rows */
export const WRAP_DEPTH = 24;
const WRAP_OPTIONS: Record<string, string> = {
  'elk.layered.wrapping.strategy': 'MULTI_EDGE',
  'elk.aspectRatio': '1.6',
};

const NODE_OPTIONS: Record<string, string> = {
  'elk.portConstraints': 'FIXED_POS',
  'elk.portLabels.placement': 'OUTSIDE',
  'elk.nodeSize.constraints': '',
};

export interface ElkBuild {
  graph: ElkNode;
  /** elk edge id -> net id */
  edgeNet: Map<string, string>;
}

export function buildElkGraph(level: LevelView, opts: LayoutOptions, measure: Measure): ElkBuild {
  const visible = level.blocks.filter((b) => opts.showGlue || b.kind !== 'glue');
  const visibleIds = new Set(visible.map((b) => b.id));
  const root: ElkNode = { id: 'root', layoutOptions: { ...ROOT_OPTIONS }, children: [], edges: [] };
  if (visible.length + level.ports.length > LARGE_GRAPH) Object.assign(root.layoutOptions!, LARGE_GRAPH_OPTIONS);

  // generate frames as compound nodes
  const frameNodes = new Map<string, ElkNode>();
  for (const f of level.frames) {
    frameNodes.set(f.id, {
      id: nodeId.frame(f.id),
      layoutOptions: {
        'elk.padding': `[top=${G.frame.padTop},left=${G.frame.pad},bottom=${G.frame.pad},right=${G.frame.pad}]`,
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': '(120,60)',
      },
      children: [],
    });
  }
  const containerOf = (frameId?: string): ElkNode => (frameId && frameNodes.get(frameId)) || root;
  for (const f of level.frames) containerOf(f.parentId).children!.push(frameNodes.get(f.id)!);

  // pins (the level's own ports)
  for (const p of level.ports) {
    const { w, h } = pinGeometry(p, measure);
    const id = nodeId.pin(p.name);
    const side: Side = p.dir === 'in' || p.dir === 'linkage' ? 'E' : 'W';
    const port: ElkPort = {
      id: portId(id, p.name),
      width: G.portSize,
      height: G.portSize,
      x: side === 'E' ? w : -G.portSize,
      y: h / 2 - G.portSize / 2,
      layoutOptions: { 'elk.port.side': elkSide(side) },
    };
    root.children!.push({
      id,
      width: w,
      height: h,
      ports: [port],
      layoutOptions: {
        ...NODE_OPTIONS,
        'elk.layered.layering.layerConstraint': side === 'E' ? 'FIRST_SEPARATE' : 'LAST_SEPARATE',
      },
    });
  }

  // blocks
  for (const b of visible) {
    const g = blockGeometry(b, measure, opts.generics);
    const id = nodeId.block(b.id);
    const ports: ElkPort[] = [];
    const add = (p: BlockPort, i: number, side: Side) => {
      const labels: ElkLabel[] = [];
      if (b.kind !== 'glue') {
        const text = portLabelText(p);
        if (text) {
          const width = p.isBus && p.widthLabel && !p.tie ? ` ${p.widthLabel}` : '';
          labels.push({ id: `${portId(id, p.name)}:l`, text: text + width, width: measure(text + width, 'label') + 2, height: G.labelH });
        }
      }
      ports.push({
        id: portId(id, p.name),
        width: G.portSize,
        height: G.portSize,
        x: side === 'W' ? -G.portSize : g.w,
        y: g.rowY(i) - G.portSize / 2,
        labels,
        layoutOptions: { 'elk.port.side': elkSide(side), 'elk.port.index': String(side === 'W' ? 1000 - i : i) },
      });
    };
    g.west.forEach((p, i) => add(p, i, 'W'));
    g.east.forEach((p, i) => add(p, i, 'E'));
    containerOf(b.frameId).children!.push({ id, width: g.w, height: g.h, ports, layoutOptions: { ...NODE_OPTIONS } });
  }

  // nets -> edges (driver -> every other endpoint)
  const edgeNet = new Map<string, string>();
  for (const n of level.nets) {
    const ends: { port: string; role: string }[] = [];
    const seen = new Set<string>();
    for (const c of n.connections) {
      let pid: string;
      if (c.block === BOUNDARY) pid = portId(nodeId.pin(c.port), c.port);
      else {
        if (!visibleIds.has(c.block)) continue;
        pid = portId(nodeId.block(c.block), c.port);
      }
      if (seen.has(pid)) continue;
      seen.add(pid);
      ends.push({ port: pid, role: c.role });
    }
    if (ends.length < 2) continue;
    const src = ends.find((e) => e.role === 'driver') ?? ends.find((e) => e.role === 'bidir') ?? ends[0];
    let k = 0;
    for (const e of ends) {
      if (e === src) continue;
      const id = `e:${n.id}:${k++}`;
      edgeNet.set(id, n.id);
      (root.edges as ElkExtendedEdge[]).push({ id, sources: [src.port], targets: [e.port] });
    }
  }
  if (chainDepth(root.edges as ElkExtendedEdge[]) > WRAP_DEPTH) Object.assign(root.layoutOptions!, WRAP_OPTIONS);
  return { graph: root, edgeNet };
}

/** longest node chain along edges (cycles broken at back edges); a cheap estimate of ELK's layer count */
export function chainDepth(edges: ElkExtendedEdge[]): number {
  const succ = new Map<string, Set<string>>();
  const node = (port: string) => port.slice(0, port.indexOf('#'));
  for (const e of edges) {
    const a = node(e.sources[0]);
    const b = node(e.targets[0]);
    if (a === b) continue;
    let s = succ.get(a);
    if (!s) succ.set(a, (s = new Set()));
    s.add(b);
  }
  const depth = new Map<string, number>();
  const onStack = new Set<string>();
  let best = 0;
  // iterative DFS so deep chains cannot overflow the stack
  for (const start of succ.keys()) {
    if (depth.has(start)) continue;
    const stack: { n: string; it: Iterator<string> }[] = [{ n: start, it: (succ.get(start) ?? new Set<string>()).values() }];
    onStack.add(start);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const nx = top.it.next();
      if (nx.done) {
        let d = 1;
        for (const m of succ.get(top.n) ?? []) if (!onStack.has(m) || depth.has(m)) d = Math.max(d, 1 + (depth.get(m) ?? 0));
        depth.set(top.n, d);
        best = Math.max(best, d);
        onStack.delete(top.n);
        stack.pop();
        continue;
      }
      const m = nx.value;
      if (depth.has(m) || onStack.has(m)) continue;
      onStack.add(m);
      stack.push({ n: m, it: (succ.get(m) ?? new Set<string>()).values() });
    }
  }
  return best;
}
