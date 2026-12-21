/**
 * LevelView -> ELK graph (layered, left-to-right).
 * Blocks get fixed port positions (inputs west, outputs/inouts east, source order) so the
 * renderer can draw port rows exactly; generate frames become compound nodes; the level's
 * own entity ports become pin nodes constrained to the first / last layer.
 */
import type { ElkExtendedEdge, ElkLabel, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import type { BlockNode, BlockPort, GenericValue, LevelView, PortDir } from '../model/types';
import { G, type Measure } from './geometry';
import {
  BUNDLE_LABEL,
  bundleDir,
  bundleKind,
  bundleSide,
  clockSources,
  compilePatterns,
  groupPorts,
  prefixRegex,
  type BundleKind,
  type PortGroup,
} from './rules';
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

/** one port row of a node: a model port, or a collapsed AXI / AXIS bundle */
export interface PortRow {
  /** ELK port key on the node: the port name, or `@` + group key for a bundle */
  key: string;
  /** text drawn in the row */
  name: string;
  dir: PortDir;
  side: Side;
  isBus: boolean;
  nets: string[];
  /** model port (undefined for bundles) */
  port?: BlockPort;
  bundle?: BundleInfo;
  /** interface group (bundle / prefix) the row belongs to */
  group?: { key: string; name: string; kind: PortGroup['kind'] };
  /** first row of a new group on its side: a separator is drawn above it */
  sep?: boolean;
  /** y of the row centre, relative to the node top */
  y: number;
}

export interface BundleInfo {
  key: string;
  name: string;
  kind: BundleKind;
  /** member port names */
  members: string[];
}

export interface BlockGeometry {
  w: number;
  h: number;
  /** generic rows and the y (relative to node top) where the port rows start */
  generics: GenericRow[];
  portsTop: number;
  rows: PortRow[];
}

/** per-node rule context: interface prefixes and the groups shown collapsed */
export interface RuleContext {
  prefixes: RegExp[];
  /** group keys collapsed into one bundle row */
  collapsed?: (groupKey: string) => boolean;
}

const NO_RULES: RuleContext = { prefixes: [] };

/** arrange a node's ports into rows: clock / reset, interface groups, rest; bundles collapsed on request */
export function portRows(ports: BlockPort[], ctx: RuleContext, sideFor: (dir: PortDir) => Side, pitch: number, top: number, gap: number): { rows: PortRow[]; height: number } {
  const groups = groupPorts(ports, ctx.prefixes);
  const rows: PortRow[] = [];
  let height = 0;
  for (const side of ['W', 'E'] as Side[]) {
    let y = top;
    let prev: string | undefined;
    const push = (r: Omit<PortRow, 'y' | 'sep'>, sepKey: string) => {
      const sep = prev !== undefined && prev !== sepKey;
      if (sep) y += gap;
      rows.push({ ...r, sep: sep || undefined, y: y + pitch / 2 });
      y += pitch;
      prev = sepKey;
    };
    for (const g of groups) {
      const sepKey = g.kind === 'clock' || g.kind === 'reset' ? 'clkrst' : g.key;
      const group = g.kind === 'bundle' || g.kind === 'prefix' ? { key: g.key, name: g.name, kind: g.kind } : undefined;
      if (g.kind === 'bundle' && ctx.collapsed?.(g.key)) {
        if (bundleSide(g) !== side) continue;
        const members = g.ports.map((p) => p.name);
        const nets: string[] = [];
        for (const p of g.ports) for (const n of p.nets) if (!nets.includes(n)) nets.push(n);
        push(
          {
            key: `@${g.key}`,
            name: g.name,
            dir: bundleDir(g),
            side,
            isBus: true,
            nets,
            bundle: { key: g.key, name: g.name, kind: g.bundle!, members },
            group,
          },
          sepKey,
        );
        continue;
      }
      for (const p of g.ports) {
        if (sideFor(p.dir) !== side) continue;
        push({ key: p.name, name: p.name, dir: p.dir, side, isBus: p.isBus, nets: p.nets, port: p, group }, sepKey);
      }
    }
    height = Math.max(height, y - top);
  }
  return { rows, height };
}

/** text drawn in a bundle row (name + interface kind) */
export const bundleText = (b: BundleInfo) => `${b.name}  ${BUNDLE_LABEL[b.kind]}`;

export function blockGeometry(b: BlockNode, measure: Measure, mode?: LayoutOptions['generics'], ctx: RuleContext = NO_RULES): BlockGeometry {
  const glue = b.kind === 'glue';
  const role = glue ? 'glue' : 'port';
  const maxW = (rows: PortRow[], side: Side) =>
    rows.reduce((m, r) => (r.side === side ? Math.max(m, measure(r.bundle ? bundleText(r.bundle) : r.name, role)) : m), 0);
  if (glue) {
    const title = glueTitle(b);
    const { rows, height } = portRows(b.ports, NO_RULES, sideOf, G.glue.pitch, G.glue.headerH, 0);
    const w = Math.max(G.glue.minW, measure(title, 'glue') + 2 * G.padX, maxW(rows, 'W') + maxW(rows, 'E') + 16 + 2 * 4);
    const h = G.glue.headerH + Math.max(height, G.glue.pitch) + G.glue.padBottom;
    return { w, h, rows, generics: [], portsTop: G.glue.headerH };
  }
  const generics = genericRows(b, mode);
  const genW = generics.reduce((m, g) => Math.max(m, measure(g.text, 'generic')), 0) + 2 * G.padX;
  const portsTop = G.headerH + genericsHeight(generics.length);
  const { rows, height } = portRows(b.ports, ctx, sideOf, G.pitch, portsTop, G.groupGap);
  const sub = b.arch ? `${b.entity} (${b.arch})` : b.entity;
  const titleW = Math.max(measure(b.label, 'title'), measure(sub, 'sub')) + 2 * G.padX;
  const portsW = maxW(rows, 'W') + maxW(rows, 'E') + G.innerGap + 2 * G.padX;
  const w = Math.max(G.minBlockW, titleW, portsW, genW);
  const h = portsTop + Math.max(height, G.pitch) + G.padBottom;
  return { w, h, rows, generics, portsTop };
}

export function pinGeometry(p: { name: string; isBus: boolean; widthLabel?: string }, measure: Measure): { w: number; h: number } {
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

/** a node of the build: what extract needs to turn the ELK result into a DiagramLayout */
export interface NodeMeta {
  id: string;
  kind: 'block' | 'glue' | 'pin';
  /** block id, or pin name (`@` + group key for a bundle pin) */
  ref: string;
  dir?: PortDir;
  frameId?: string;
  rows: PortRow[];
  /** text of the pin (pins only) */
  pinText?: string;
  bundle?: BundleInfo;
  clockSource?: boolean;
}

/** an interface region: blocks joined through interface ports, laid out together in a compound node */
export interface RegionMeta {
  id: string;
  label: string;
  kind?: BundleKind;
  frameId?: string;
  /** block ids */
  blocks: string[];
}

export interface ElkBuild {
  graph: ElkNode;
  /** elk edge id -> net ids (more than one for an aggregated bundle edge) */
  edgeNet: Map<string, string[]>;
  nodes: NodeMeta[];
  /** nets shown (at least partly) as labels instead of wires (clock / reset in label mode) */
  labelNets: Set<string>;
  /** elk port ids that show their net as a flag */
  flagPorts: Set<string>;
  regions: RegionMeta[];
}

/** in label mode, clock / reset nets with at least this many ends become labels (point-to-point stays wired) */
export const LABEL_FANOUT = 3;

/** group key a bundle / prefix toggle refers to on a node: `${node}|${group}` */
export const bundleToggleKey = (node: string, group: string) => `${node}|${group}`;

const P_NODE = '@pins';

export function buildElkGraph(level: LevelView, opts: LayoutOptions, measure: Measure): ElkBuild {
  const visible = level.blocks.filter((b) => opts.showGlue || b.kind !== 'glue');
  const root: ElkNode = { id: 'root', layoutOptions: { ...ROOT_OPTIONS }, children: [], edges: [] };
  const prefixes = (opts.interfaces ?? []).filter((s) => s.trim()).map(prefixRegex);
  const toggles = new Set(opts.bundleToggles ?? []);
  const collapsedFor = (node: string) => (key: string) => !!opts.bundles !== toggles.has(bundleToggleKey(node, key));
  const sources = clockSources(level, compilePatterns(opts.clockSources ?? []).res);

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

  const metas: NodeMeta[] = [];
  /** `${block}\0${port}` -> visible elk port id (a bundle port for collapsed members) */
  const vis = new Map<string, string>();
  const bundlePorts = new Set<string>();
  /** ports that keep wires for clock / reset nets in label mode: border pins and clock sources */
  const wiredEnd = new Set<string>();
  const sourcePort = new Set<string>();
  const special = (p: BlockPort) => p.isClock || p.isReset;
  /** keep clock / reset items at the top of their layer, in order */
  let firstSeq = 0;
  // the priority also orders the connected components: with label-only clocks the clock / reset sources
  // and their input pins usually form a component of their own, which is then packed first (top-left)
  /** input pin nodes (FIRST_SEPARATE), and clock sources that may go into the first layer */
  const inputPins = new Set<string>();
  const firstCandidates: { id: string; options: Record<string, string> }[] = [];
  const first = () => ({ 'elk.layered.crossingMinimization.positionChoiceConstraint': String(firstSeq++), 'elk.priority': '100' });

  // pins (the level's own ports): clock / reset first, interface groups together, bundles collapsed
  const pinRows = portRows(level.ports, { prefixes, collapsed: collapsedFor(P_NODE) }, (d) => (d === 'in' || d === 'linkage' ? 'E' : 'W'), 1, 0, 0).rows;
  // portRows lists per side; restore the group order across sides for the pin sequence
  const pinOrder = groupPorts(level.ports, prefixes).flatMap((g) => g.ports.map((p) => p.name));
  const pinRank = (r: PortRow) => pinOrder.indexOf(r.bundle ? r.bundle.members[0] : r.key);
  pinRows.sort((a, b) => pinRank(a) - pinRank(b));
  const inChain: string[] = [];
  const outChain: string[] = [];
  for (const r of pinRows) {
    const ref = r.bundle ? r.key : r.name;
    const id = nodeId.pin(ref);
    const pinText = r.bundle ? r.bundle.name : r.name;
    const widthLabel = r.bundle ? BUNDLE_LABEL[r.bundle.kind] : r.port?.widthLabel;
    const { w, h } = pinGeometry({ name: pinText, isBus: r.isBus, widthLabel }, measure);
    // an input pin has its port on the east (it drives into the level)
    const side: Side = r.dir === 'in' || r.dir === 'linkage' ? 'E' : 'W';
    const pid = portId(id, r.key);
    const port: ElkPort = {
      id: pid,
      width: G.portSize,
      height: G.portSize,
      x: side === 'E' ? w : -G.portSize,
      y: h / 2 - G.portSize / 2,
      layoutOptions: { 'elk.port.side': elkSide(side) },
    };
    const clk = !!r.port && special(r.port);
    // clock / reset pins on top of their pin column, in order; other pins below them
    const chain = side === 'E' ? inChain : outChain;
    const succOf = chain.at(-1);
    if (clk) chain.push(id);
    root.children!.push({
      id,
      width: w,
      height: h,
      ports: [port],
      layoutOptions: {
        ...NODE_OPTIONS,
        'elk.layered.layering.layerConstraint': side === 'E' ? 'FIRST_SEPARATE' : 'LAST_SEPARATE',
        ...(clk ? first() : {}),
        ...(succOf ? { 'elk.layered.crossingMinimization.inLayerSuccOf': succOf } : {}),
      },
    });
    for (const m of r.bundle ? r.bundle.members : [r.name]) vis.set(`${BOUNDARY}\u0000${m}`, pid);
    if (side === 'E') inputPins.add(id);
    wiredEnd.add(pid);
    if (r.bundle) bundlePorts.add(pid);
    metas.push({ id, kind: 'pin', ref, dir: r.dir, rows: [{ ...r, side, y: h / 2 }], pinText, bundle: r.bundle });
  }

  // blocks: clock / reset sources first (top-left), each with ports in rule order
  const driversOf = new Map<string, string[]>();
  for (const n of level.nets)
    driversOf.set(
      n.id,
      n.connections.filter((c) => c.role !== 'load' && c.block !== BOUNDARY).map((c) => c.block),
    );
  const ordered = [...visible.filter((b) => sources.has(b.id)), ...visible.filter((b) => !sources.has(b.id))];
  const geoms = new Map(ordered.map((b) => [b.id, blockGeometry(b, measure, opts.generics, { prefixes, collapsed: collapsedFor(b.id) })]));
  // interface regions become compound nodes, so ELK keeps their blocks together
  const regions = opts.regions ? interfaceRegions(level, ordered, geoms) : [];
  const regionOf = new Map<string, RegionMeta>();
  for (const r of regions) for (const b of r.blocks) regionOf.set(b, r);
  const regionNodes = new Map<string, ElkNode>();
  const placeIn = (b: BlockNode): ElkNode => {
    const r = regionOf.get(b.id);
    if (!r) return containerOf(b.frameId);
    let n = regionNodes.get(r.id);
    if (!n) {
      n = {
        id: r.id,
        layoutOptions: {
          'elk.padding': `[top=${G.region.padTop},left=${G.region.pad},bottom=${G.region.pad},right=${G.region.pad}]`,
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': '(80,40)',
        },
        children: [],
      };
      regionNodes.set(r.id, n);
      containerOf(r.frameId).children!.push(n);
    }
    return n;
  };
  for (const b of ordered) {
    const id = nodeId.block(b.id);
    const g = geoms.get(b.id)!;
    const ports: ElkPort[] = [];
    let wi = 0;
    let ei = 0;
    for (const r of g.rows) {
      const pid = portId(id, r.key);
      const labels: ElkLabel[] = [];
      const text = rowLabel(b, r, opts);
      if (text) labels.push({ id: `${pid}:l`, text, width: measure(text, 'label') + 2, height: G.labelH });
      const i = r.side === 'W' ? wi++ : ei++;
      ports.push({
        id: pid,
        width: G.portSize,
        height: G.portSize,
        x: r.side === 'W' ? -G.portSize : g.w,
        y: r.y - G.portSize / 2,
        labels,
        layoutOptions: { 'elk.port.side': elkSide(r.side), 'elk.port.index': String(r.side === 'W' ? 1000 - i : i) },
      });
      for (const m of r.bundle ? r.bundle.members : [r.key]) vis.set(`${b.id}\u0000${m}`, pid);
      if (r.bundle) bundlePorts.add(pid);
      if (sources.has(b.id)) {
        wiredEnd.add(pid);
        sourcePort.add(pid);
      }
    }
    const source = sources.has(b.id);
    const layoutOptions: Record<string, string> = { ...NODE_OPTIONS };
    if (source) {
      Object.assign(layoutOptions, first());
      // only pull it into the first layer when no ordinary block feeds it (that would reverse edges)
      const fedByLogic = b.ports.some(
        (p) => p.dir === 'in' && !p.isClock && p.nets.some((n) => (driversOf.get(n) ?? []).some((d) => d !== b.id && !sources.has(d))),
      );
      const parent = placeIn(b);
      if (!fedByLogic && parent === root) firstCandidates.push({ id, options: layoutOptions });
    }
    placeIn(b).children!.push({ id, width: g.w, height: g.h, ports, layoutOptions });
    metas.push({ id, kind: b.kind === 'glue' ? 'glue' : 'block', ref: b.id, frameId: b.frameId, rows: g.rows, clockSource: source || undefined });
  }

  // nets -> edges (driver -> every other endpoint); bundle endpoints are merged into one edge per port pair
  const edgeNet = new Map<string, string[]>();
  const labelNets = new Set<string>();
  const flagPorts = new Set<string>();
  const pairs = new Map<string, { a: string; b: string; ab: number; ba: number; nets: string[] }>();
  for (const n of level.nets) {
    const ends: { port: string; role: string }[] = [];
    const seen = new Set<string>();
    for (const c of n.connections) {
      const pid = vis.get(`${c.block}\u0000${c.port}`);
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      ends.push({ port: pid, role: c.role });
    }
    if (ends.length < 2) continue;
    let wired = ends;
    const fromSource = ends.some((e) => e.role === 'driver' && sourcePort.has(e.port));
    if (opts.clockLabels && (((n.isClock || n.isReset) && ends.length >= LABEL_FANOUT) || fromSource)) {
      // label mode: distributed clock / reset nets, and every net driven by a clock / reset source, stay
      // wired only between border pins and sources (clock input -> MMCM); every other end shows the net
      // name as a flag. This detaches the sources from the logic, so they are packed top-left.
      wired = ends.filter((e) => wiredEnd.has(e.port));
      if (wired.length < ends.length) {
        labelNets.add(n.id);
        for (const e of ends) if (!wiredEnd.has(e.port) || e.role !== 'load') flagPorts.add(e.port);
      }
      if (wired.length < 2) continue;
    }
    const src = wired.find((e) => e.role === 'driver') ?? wired.find((e) => e.role === 'bidir') ?? wired[0];
    let k = 0;
    for (const e of wired) {
      if (e === src) continue;
      if (bundlePorts.has(src.port) || bundlePorts.has(e.port)) {
        const [a, b] = src.port < e.port ? [src.port, e.port] : [e.port, src.port];
        const key = `${a}|${b}`;
        let p = pairs.get(key);
        if (!p) pairs.set(key, (p = { a, b, ab: 0, ba: 0, nets: [] }));
        if (src.port === a) p.ab++;
        else p.ba++;
        if (!p.nets.includes(n.id)) p.nets.push(n.id);
        continue;
      }
      const id = `e:${n.id}:${k++}`;
      edgeNet.set(id, [n.id]);
      (root.edges as ElkExtendedEdge[]).push({ id, sources: [src.port], targets: [e.port] });
    }
  }
  for (const [key, p] of pairs) {
    const id = `e:B:${key}`;
    edgeNet.set(id, p.nets);
    const [from, to] = p.ab >= p.ba ? [p.a, p.b] : [p.b, p.a];
    (root.edges as ElkExtendedEdge[]).push({
      id,
      sources: [from],
      targets: [to],
      layoutOptions: { 'elk.layered.priority.straightness': '8', 'elk.layered.priority.shortness': '8' },
    });
  }

  // ELK rejects the whole graph when a FIRST node has a wire coming in from anything but a FIRST_SEPARATE
  // node (an input pin), e.g. a clock generator driving a reset generator. Decide on the final wires.
  const incoming = new Map<string, Set<string>>();
  for (const e of root.edges as ElkExtendedEdge[]) {
    const from = e.sources[0].slice(0, e.sources[0].indexOf('#'));
    const to = e.targets[0].slice(0, e.targets[0].indexOf('#'));
    if (from === to) continue;
    let s = incoming.get(to);
    if (!s) incoming.set(to, (s = new Set()));
    s.add(from);
  }
  for (const c of firstCandidates)
    if ([...(incoming.get(c.id) ?? [])].every((n) => inputPins.has(n))) c.options['elk.layered.layering.layerConstraint'] = 'FIRST';

  if (metas.length > LARGE_GRAPH) Object.assign(root.layoutOptions!, LARGE_GRAPH_OPTIONS);
  if (chainDepth(root.edges as ElkExtendedEdge[]) > WRAP_DEPTH) Object.assign(root.layoutOptions!, WRAP_OPTIONS);
  return { graph: root, edgeNet, nodes: metas, labelNets, flagPorts, regions };
}

/** net label next to a block port row: connected expression, tie value; glue ports only in label mode */
export function rowLabel(b: BlockNode, r: PortRow, opts: LayoutOptions): string | undefined {
  if (!r.port) return undefined;
  const p = r.port;
  if (b.kind === 'glue') return opts.clockLabels && special(p) && !p.tie ? truncate(p.actuals.join(', ')) || undefined : undefined;
  const text = portLabelText(p);
  if (!text) return undefined;
  return p.isBus && p.widthLabel && !p.tie ? `${text} ${p.widthLabel}` : text;
}

const special = (p: BlockPort) => !!(p.isClock || p.isReset);

/**
 * Blocks joined through interface ports (a recognised bundle or a configured prefix group on both ends
 * of a net) form a region; blocks in different generate frames are never joined.
 */
export function interfaceRegions(level: LevelView, blocks: BlockNode[], geoms: Map<string, BlockGeometry>): RegionMeta[] {
  const groupOf = new Map<string, { name: string; kind?: BundleKind }>();
  for (const b of blocks) {
    if (b.kind !== 'instance') continue;
    for (const r of geoms.get(b.id)?.rows ?? []) {
      if (!r.group) continue;
      const g = { name: r.group.name, kind: r.bundle?.kind ?? (r.group.kind === 'bundle' ? bundleOfRow(b, r) : undefined) };
      for (const m of r.bundle ? r.bundle.members : [r.key]) groupOf.set(`${b.id}\u0000${m}`, g);
    }
  }
  const frameOf = new Map(blocks.map((b) => [b.id, b.frameId ?? '']));
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      const p = parent.get(x)!;
      parent.set(x, parent.get(p)!);
      x = p;
    }
    return x;
  };
  const names = new Map<string, Set<string>>();
  const kinds = new Map<string, BundleKind>();
  const joins: { a: string; b: string; names: string[]; kind?: BundleKind }[] = [];
  for (const n of level.nets) {
    const ends = new Map<string, { name: string; kind?: BundleKind }>();
    for (const c of n.connections) {
      if (c.block === BOUNDARY) continue;
      const g = groupOf.get(`${c.block}\u0000${c.port}`);
      if (g && !ends.has(c.block)) ends.set(c.block, g);
    }
    const ids = [...ends.keys()];
    for (let i = 1; i < ids.length; i++)
      if (frameOf.get(ids[i]) === frameOf.get(ids[0]))
        joins.push({ a: ids[0], b: ids[i], names: [ends.get(ids[0])!.name, ends.get(ids[i])!.name], kind: ends.get(ids[0])!.kind ?? ends.get(ids[i])!.kind });
  }
  for (const j of joins) {
    for (const x of [j.a, j.b]) if (!parent.has(x)) parent.set(x, x);
    const ra = find(j.a);
    const rb = find(j.b);
    if (ra !== rb) parent.set(rb, ra);
  }
  for (const j of joins) {
    const r = find(j.a);
    const s = names.get(r) ?? new Set();
    j.names.forEach((x) => s.add(x));
    names.set(r, s);
    if (j.kind && !kinds.has(r)) kinds.set(r, j.kind);
  }
  const members = new Map<string, string[]>();
  for (const b of blocks) {
    if (!parent.has(b.id)) continue;
    const r = find(b.id);
    const l = members.get(r) ?? [];
    l.push(b.id);
    members.set(r, l);
  }
  const out: RegionMeta[] = [];
  for (const [r, ids] of members) {
    if (ids.length < 2) continue;
    const nm = [...(names.get(r) ?? [])].sort();
    const kind = kinds.get(r);
    const label = (nm.length > 3 ? [...nm.slice(0, 3), '…'] : nm).join(' · ') + (kind ? `  (${BUNDLE_LABEL[kind]})` : '');
    out.push({ id: `r:${ids[0]}`, label, kind, frameId: frameOf.get(ids[0]) || undefined, blocks: ids });
  }
  return out;
}

/** bundle kind of an expanded bundle row's group */
function bundleOfRow(b: BlockNode, r: PortRow): BundleKind | undefined {
  const pre = r.group!.key;
  return bundleKind(b.ports.filter((p) => p.name.toLowerCase().startsWith(pre)).map((p) => p.name.slice(pre.length)));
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
