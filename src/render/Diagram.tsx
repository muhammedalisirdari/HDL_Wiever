/**
 * SVG block diagram of one level. Geometry comes from DiagramLayout; semantics (names,
 * directions, ties) from the LevelView. Pan/zoom is applied imperatively (viewport.ts);
 * highlight changes only re-render the memoized elements whose color changed.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BlockNode, BlockPort, LevelView, Net } from '../model/types';
import type { DEdge, DFrame, DiagramLayout, DNode, DPort, DRegion, LayoutOptions } from '../layout/types';
import { G } from '../layout/geometry';
import { BOUNDARY, genericRows, glueTitle } from '../layout/buildElkGraph';
import { BUNDLE_LABEL } from '../layout/rules';
import { applyManual, clampPos, portNode } from '../layout/manual';
import { t } from '../i18n';
import { PINS_NODE, useStore, type Highlight } from '../store/store';
import { hierarchyIndex } from '../store/navigation';
import { clockDomains, type LevelDomains } from '../store/domains';
import { entityKey, instanceKey } from '../settings/settings';
import { viewport, type View } from './viewport';
import { Minimap } from './Minimap';
import { Tooltip, type TipLookups } from './Tooltip';
import { ContextMenu, type MenuItem, type MenuState } from '../ui/ContextMenu';

type Hl = { color: string; blink: string } | undefined;

const pathD = (pts: [number, number][]) => 'M' + pts.map((p) => `${round(p[0])},${round(p[1])}`).join('L');
const round = (v: number) => Math.round(v * 10) / 10;
const edgeD = (e: DEdge) => e.paths.map(pathD).join(' ');

/** shallow prop equality, with arrays compared item by item (a moved node must not re-render the others) */
function sameProps<P extends object>(a: P, b: P): boolean {
  for (const k of Object.keys(a) as (keyof P)[]) {
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i])) continue;
    return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
}

// ---------------------------------------------------------------- edges

const EdgeView = memo(function EdgeView({ e, hl, color }: { e: DEdge; hl: Hl; color?: string }) {
  const d = edgeD(e);
  const style = hl ? ({ '--hl': hl.color } as React.CSSProperties) : color ? ({ '--dc': color } as React.CSSProperties) : undefined;
  return (
    <g
      className={`edge ${e.bundle ? 'bundle' : e.isBus ? 'bus' : 'bit'}${hl ? ` hl ${hl.blink}` : ''}${color && !hl ? ' dom' : ''}`}
      data-edge={e.id}
      data-nets={e.nets.join(' ')}
      data-multi={e.bundle ? '' : undefined}
      style={style}
    >
      <path className="hit" d={d} />
      <path className="vis" d={d} />
      {e.bundle && <path className="core" d={d} />}
      {e.junctions.map(([x, y], i) => (
        <circle key={i} className="junction" cx={x} cy={y} r={e.bundle ? 4 : e.isBus ? 3 : 2.2} />
      ))}
    </g>
  );
});

// ---------------------------------------------------------------- ports

const PortGlyph = ({ p, nodeX, nodeW }: { p: DPort; nodeX: number; nodeW: number }) => {
  // border x where the stub meets the node
  const bx = p.side === 'W' ? nodeX : nodeX + nodeW;
  const ox = p.x; // outer end of the stub
  const y = p.y;
  const s = p.bundle ? 5 : 3.5;
  const l = p.bundle ? 8 : 6;
  let glyph: React.ReactNode;
  if (p.dir === 'inout' || p.dir === 'linkage') {
    const cx = (bx + ox) / 2;
    glyph = <path className="glyph" d={`M${cx - 4},${y}L${cx},${y - s}L${cx + 4},${y}L${cx},${y + s}Z`} />;
  } else if (p.side === 'W') {
    glyph = <path className="glyph" d={`M${bx - l},${y - s}L${bx},${y}L${bx - l},${y + s}Z`} />;
  } else {
    glyph = (
      <path className={`glyph${p.dir === 'buffer' ? ' hollow' : ''}`} d={`M${bx},${y - s}L${bx + l},${y}L${bx},${y + s}Z`} />
    );
  }
  return (
    <>
      <line className="stub" x1={ox} y1={y} x2={bx} y2={y} />
      {glyph}
    </>
  );
};

const TieMark = ({ p }: { p: DPort }) => {
  if (!p.tie) return null;
  const x = p.x;
  const y = p.y;
  if (p.tie.kind === 'open')
    return <path className="tie open" d={`M${x - 3},${y - 3}L${x + 3},${y + 3}M${x - 3},${y + 3}L${x + 3},${y - 3}`} />;
  return <circle className={`tie ${p.tie.kind}`} cx={x} cy={y} r={2.6} />;
};

const BlockPortView = memo(function BlockPortView({
  p,
  node,
  glue,
  hl,
  flagColor,
}: {
  p: DPort;
  node: DNode;
  glue: boolean;
  hl: Hl;
  flagColor?: string;
}) {
  const inner = p.side === 'W' ? node.x + (glue ? 4 : G.padX) : node.x + node.w - (glue ? 4 : G.padX);
  // generous click target: the port row from the block's middle out to the net label
  const mid = node.x + node.w / 2;
  const outer = p.side === 'W' ? Math.min(p.x, p.label?.x ?? p.x) : Math.max(p.x, p.label ? p.label.x + p.label.w : p.x);
  const pitch = glue ? G.glue.pitch : G.pitch;
  const rowH = pitch - 2;
  const hx = p.side === 'W' ? outer : mid;
  const hw = p.side === 'W' ? mid - outer : outer - mid;
  const cls = `port ${p.side} ${p.bundle ? 'bundle' : p.isBus ? 'bus' : 'bit'}${p.tie ? ` tied ${p.tie.kind}` : ''}${p.flag ? ' flagged' : ''}${hl ? ` hl ${hl.blink}` : ''}`;
  const sepY = p.y - pitch / 2 - G.groupGap / 2;
  return (
    <g
      className={cls}
      data-port={p.ref}
      data-pid={p.id}
      data-bundle={p.bundle?.key}
      data-nets={p.nets.join(' ') || undefined}
      data-multi={p.bundle ? '' : undefined}
      style={hl ? ({ '--hl': hl.color } as React.CSSProperties) : flagColor ? ({ '--dc': flagColor } as React.CSSProperties) : undefined}
    >
      {p.sep && !glue && <line className="gsep" x1={p.side === 'W' ? node.x : mid + 6} y1={sepY} x2={p.side === 'W' ? mid - 6 : node.x + node.w} y2={sepY} />}
      <rect className="phit" x={hx} y={p.y - rowH / 2 - 2} width={Math.max(0, hw)} height={rowH} />
      <PortGlyph p={p} nodeX={node.x} nodeW={node.w} />
      <text className={glue ? 'gname' : p.bundle ? 'pname bname' : 'pname'} x={inner} y={p.y + 3.8} textAnchor={p.side === 'W' ? 'start' : 'end'}>
        {p.side === 'E' && p.bundle && <tspan className="bkind">{BUNDLE_LABEL[p.bundle.kind]}  </tspan>}
        {p.name}
        {p.side === 'W' && p.bundle && <tspan className="bkind">  {BUNDLE_LABEL[p.bundle.kind]}</tspan>}
      </text>
      <TieMark p={p} />
      {p.label && p.flag && (
        <rect className="flag" x={p.label.x - 3} y={p.label.y - 0.5} width={p.label.w + 4} height={p.label.h + 1} rx={2.5} />
      )}
      {p.label && (
        <text className={`plabel${p.tie ? ' tietext' : ''}${p.flag ? ' flagtext' : ''}`} x={p.label.x} y={p.label.y + 10}>
          {p.label.text}
          {p.label.width && <tspan className="pwidth"> {p.label.width}</tspan>}
        </text>
      )}
    </g>
  );
}, sameProps);

// ---------------------------------------------------------------- nodes

const BlockBody = memo(function BlockBody({
  node,
  block,
  generics,
  fill,
  dots,
}: {
  node: DNode;
  block: BlockNode;
  generics?: LayoutOptions['generics'];
  fill?: string;
  dots?: string[];
}) {
  const glue = block.kind === 'glue';
  const sub = block.arch ? `${block.entity} (${block.arch})` : block.entity;
  const rows = genericRows(block, generics);
  return (
    <g className="body">
      <rect className="frame-rect" x={node.x} y={node.y} width={node.w} height={node.h} rx={glue ? 2 : 3} style={fill ? { fill } : undefined} />
      {glue ? (
        <text className="gtitle" x={node.x + node.w / 2} y={node.y + 11.5} textAnchor="middle">
          {glueTitle(block)}
        </text>
      ) : (
        <>
          <text className="btitle" x={node.x + G.padX} y={node.y + 15}>
            {block.label}
          </text>
          <text className="bsub" x={node.x + G.padX} y={node.y + 29}>
            {sub}
          </text>
          <line className="sep" x1={node.x} y1={node.y + G.headerH - 2} x2={node.x + node.w} y2={node.y + G.headerH - 2} />
          {block.isBlackBox && (
            <text className="bbtag" x={node.x + node.w - 5} y={node.y + 11} textAnchor="end">
              {t('level.blackBox')}
            </text>
          )}
          {block.childPath && <ChildMark x={node.x + node.w - 17} y={node.y + 5} />}
          {node.clockSource && <ClockMark x={node.x + node.w - (block.childPath ? 31 : 13)} y={node.y + 11} />}
          {rows.map((g, i) => (
            <text
              key={i}
              className={`gen${g.isDefault ? ' default' : ''}${g.missing ? ' missing' : ''}`}
              x={node.x + G.padX}
              y={node.y + G.headerH + G.generic.padTop + i * G.generic.pitch + 9.5}
            >
              {g.text}
            </text>
          ))}
        </>
      )}
      {dots?.map((c, i) => (
        <circle key={i} className="domdot" cx={node.x + node.w - 6 - i * 9} cy={node.y + node.h - 6} r={3.2} style={{ fill: c }} />
      ))}
    </g>
  );
}, sameProps);

/** "has a level below" marker: two stacked sheets */
const ChildMark = ({ x, y }: { x: number; y: number }) => (
  <g className="childmark">
    <rect x={x + 3} y={y} width={10} height={8} rx={1} />
    <rect x={x} y={y + 3} width={10} height={8} rx={1} />
  </g>
);

/** clock / reset generator marker: a small square wave */
const ClockMark = ({ x, y }: { x: number; y: number }) => (
  <path className="clkmark" d={`M${x - 6},${y + 3}h3v-6h3v6h3v-6h3`} />
);

const nodeClass = (block: BlockNode) => `node ${block.kind === 'glue' ? 'glue' : 'block'}${block.isBlackBox ? ' blackbox' : ''}`;

interface Paint {
  fill?: string;
  dots?: string[];
}

/** a block with its ports; `ports` may be a subset (the highlight layer passes only the lit ones) */
const BlockView = memo(function BlockView({
  node,
  block,
  ports,
  hls,
  body = true,
  generics,
  paint,
  netColors,
}: {
  node: DNode;
  block: BlockNode;
  ports: DPort[];
  hls?: Hl[];
  body?: boolean;
  generics?: LayoutOptions['generics'];
  paint?: Paint;
  netColors?: Map<string, string>;
}) {
  const glue = block.kind === 'glue';
  return (
    <g className={nodeClass(block)} data-block={block.id} data-node={node.id}>
      {body && <BlockBody node={node} block={block} generics={generics} fill={paint?.fill} dots={paint?.dots} />}
      {ports.map((p, i) => (
        <BlockPortView key={p.id} p={p} node={node} glue={glue} hl={hls?.[i]} flagColor={p.flag ? netColors?.get(p.nets[0]) : undefined} />
      ))}
    </g>
  );
}, sameProps);

const PinView = memo(function PinView({ node, port, bp, hl, color }: { node: DNode; port?: DPort; bp?: BlockPort; hl: Hl; color?: string }) {
  const { x, y, w, h } = node;
  const tip = G.pin.tip;
  const m = y + h / 2;
  let d: string;
  if (node.dir === 'inout' || node.dir === 'linkage')
    d = `M${x},${m}L${x + tip},${y}L${x + w - tip},${y}L${x + w},${m}L${x + w - tip},${y + h}L${x + tip},${y + h}Z`;
  else d = `M${x},${y}L${x + w - tip},${y}L${x + w},${m}L${x + w - tip},${y + h}L${x},${y + h}Z`;
  const width = node.bundle ? BUNDLE_LABEL[node.bundle.kind] : bp?.isBus && bp.widthLabel ? bp.widthLabel : '';
  const textX = node.dir === 'inout' ? x + w / 2 : x + (w - tip) / 2;
  const style = hl ? ({ '--hl': hl.color } as React.CSSProperties) : color ? ({ '--dc': color } as React.CSSProperties) : undefined;
  return (
    <g
      className={`node pin ${node.dir}${node.bundle ? ' bundle' : ''}${port?.flag ? ' flagged' : ''}${color && !hl ? ' dom' : ''}${hl ? ` hl ${hl.blink}` : ''}`}
      data-pin={node.bundle ? undefined : node.ref}
      data-node={node.id}
      data-bundle={node.bundle?.key}
      data-pid={port?.id}
      data-nets={port?.nets.join(' ') || undefined}
      data-multi={node.bundle ? '' : undefined}
      style={style}
    >
      <path className="pinshape" d={d} />
      <text className="pinname" x={textX} y={m + 3.8} textAnchor="middle">
        {node.text ?? node.ref}
        {width && <tspan className="pwidth"> {width}</tspan>}
      </text>
    </g>
  );
});

const FrameView = memo(function FrameView({ f }: { f: DFrame }) {
  const title = `${f.label}: ${f.header}${f.branch !== undefined && !f.header.endsWith(f.branch) ? `  [${f.branch}]` : ''}`;
  return (
    <g className={`frame ${f.genKind}${f.inactive ? ' inactive' : ''}`}>
      <rect x={f.x} y={f.y} width={f.w} height={f.h} rx={6} />
      <text className="ftitle" x={f.x + 8} y={f.y + 16}>
        {title}
      </text>
      {f.badge && (
        <g className="badge">
          <rect x={f.x + f.w - 8 - (f.badge.length * 7 + 10)} y={f.y + 5} width={f.badge.length * 7 + 10} height={16} rx={8} />
          <text x={f.x + f.w - 8 - (f.badge.length * 7 + 10) / 2} y={f.y + 16.5} textAnchor="middle">
            {f.badge}
          </text>
        </g>
      )}
    </g>
  );
});

const RegionView = memo(function RegionView({ r }: { r: DRegion }) {
  return (
    <g className={`region ${r.kind ?? 'prefix'}`} data-region={r.id}>
      <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={10} />
      <text x={r.x + 10} y={r.y + 14}>
        {r.label}
      </text>
    </g>
  );
});

// ---------------------------------------------------------------- diagram

/** last view of every level shown, so Back / Up return to where the user was */
const savedViews = new Map<string, View>();

/** a light tint of a strong colour, for block fills in the clock-domain view */
function tint(hex: string, amount = 0.82): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
}

export function Diagram({ layout, level }: { layout: DiagramLayout; level: LevelView }) {
  const highlights = useStore((s) => s.highlights);
  const highlightNet = useStore((s) => s.highlightNet);
  const selectedBlock = useStore((s) => s.selectedBlock);
  const pendingFocus = useStore((s) => s.pendingFocus);
  const project = useStore((s) => s.project);
  const colorMode = useStore((s) => s.settings.view.colorMode);
  const showRegions = useStore((s) => s.settings.view.regions);
  const colors = useStore((s) => s.settings.colors);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const ovRef = useRef<SVGGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // static lookups for this layout
  const data = useMemo(() => {
    const blocks = new Map(level.blocks.map((b) => [b.id, b]));
    const pins = new Map(level.ports.map((p) => [p.name, p]));
    const nets = new Map(level.nets.map((n) => [n.id, n]));
    const portsByNode = new Map<string, DPort[]>();
    const portById = new Map<string, DPort>();
    for (const p of layout.ports) {
      const l = portsByNode.get(p.nodeId) ?? [];
      l.push(p);
      portsByNode.set(p.nodeId, l);
      portById.set(p.id, p);
    }
    const nodeById = new Map(layout.nodes.map((n) => [n.id, n]));
    return { blocks, pins, nets, portsByNode, portById, nodeById };
  }, [layout, level]);

  // colours: user block colours, or clock domains for blocks and nets
  const domains: LevelDomains | undefined = useMemo(
    () => (colorMode === 'domains' && project ? clockDomains(project.result).level(level.path) : undefined),
    [colorMode, project, level.path],
  );
  const paint = useMemo(() => {
    const m = new Map<string, Paint>();
    for (const b of level.blocks) {
      if (domains) {
        const ds = domains.block.get(b.id);
        if (!ds?.length) continue;
        const cs = ds.map((id) => domainColor(project, id));
        m.set(b.id, { fill: b.kind === 'instance' ? tint(cs[0]) : undefined, dots: cs });
      } else {
        const c = colors.instance[instanceKey(level.path, b.id)] ?? colors.entity[entityKey(b.entity)];
        if (c) m.set(b.id, { fill: c });
      }
    }
    return m;
  }, [domains, colors, level, project]);
  const netColors = useMemo(() => {
    const m = new Map<string, string>();
    if (domains) for (const [net, id] of domains.net) m.set(net, domainColor(project, id));
    return m;
  }, [domains, project]);

  const tip = useMemo((): TipLookups => {
    const ix = hierarchyIndex(project?.result.hierarchy);
    const parent = ix.parent.get(level.path);
    const pn = parent ? ix.nodes.get(parent) : undefined;
    const parentLabel = pn ? (ix.parent.has(pn.path) ? pn.instLabel : pn.entity) : undefined;
    return { ...data, level, parentLabel, ports: data.portById };
  }, [data, level, project]);

  const hlMap = useMemo(() => {
    const m = new Map<string, Hl>();
    for (const h of highlights) m.set(h.net, { color: h.color, blink: h.seq % 2 ? 'blink-a' : 'blink-b' });
    return m;
  }, [highlights]);

  // a newly shown level: focus the followed port, else restore the last view of it, else fit
  const viewKey = `${project?.id}:${layout.path}`;
  const shownFor = useRef<string>('');
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    viewport.setSize(el.clientWidth, el.clientHeight);
    const focus = useStore.getState().pendingFocus;
    if (focus && focus.path === layout.path) {
      const r = focusRect(layout, focus);
      if (r) viewport.focus(r, 1);
      useStore.getState().clearPendingFocus();
    } else if (shownFor.current !== viewKey) {
      const saved = savedViews.get(viewKey);
      if (saved) viewport.set(saved);
      else viewport.fit({ x: 0, y: 0, w: layout.width, h: layout.height });
    }
    shownFor.current = viewKey;
  }, [layout, viewKey, pendingFocus]);
  useEffect(() => () => void savedViews.set(viewKey, viewport.view), [viewKey]);

  // Apply the viewport imperatively. Pans go straight to the SVG transform. Changing the SVG scale makes
  // Chrome re-lay out every text node (~0.3 s at 200 blocks), so on big levels a zoom is previewed as a
  // CSS transform of the <svg> boxes (paint only) and the real scale is committed once the zoom pauses.
  const ovSvgRef = useRef<SVGSVGElement>(null);
  const big = useRef(false);
  big.current = layout.ports.length + layout.edges.length > BIG_LEVEL;
  useEffect(() => {
    let committed: View | undefined;
    let timer = 0;
    const commit = (v: View) => {
      window.clearTimeout(timer);
      timer = 0;
      const tr = transformOf(v);
      gRef.current?.setAttribute('transform', tr);
      ovRef.current?.setAttribute('transform', tr);
      for (const el of [svgRef.current, ovSvgRef.current]) if (el) el.style.transform = '';
      wrapRef.current?.classList.toggle('lod-low', v.k < 0.45);
      committed = v;
    };
    const unsubscribe = viewport.subscribe((v) => {
      if (!committed || !big.current || (!timer && v.k === committed.k)) return commit(v);
      const s = v.k / committed.k;
      const css = `translate(${v.x - s * committed.x}px,${v.y - s * committed.y}px) scale(${s})`;
      for (const el of [svgRef.current, ovSvgRef.current]) if (el) el.style.transform = css;
      wrapRef.current?.classList.toggle('lod-low', v.k < 0.45);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => commit(viewport.view), ZOOM_COMMIT_MS);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  // size tracking (the wrapper, never the <svg>: its box is CSS-transformed while a zoom is previewed)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => viewport.setSize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // wheel zoom (non-passive) + pointer pan / click, all on the wrapper
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      viewport.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---- pointer: drag a node to move it, drag the canvas to pan, click to select / highlight
  interface NodeDrag {
    id: string;
    ox: number;
    oy: number;
    pos: [number, number];
    el: SVGGElement | null;
    edges: { el: Element; paths: NodeListOf<SVGPathElement>; d: string; junctions: SVGCircleElement[] }[];
    affected: Set<string>;
    frame: number;
  }
  const drag = useRef<{ x: number; y: number; sx: number; sy: number; moved: boolean; id: number; node?: string; nd?: NodeDrag } | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const startNodeDrag = (id: string): NodeDrag | undefined => {
    const l = layoutRef.current;
    const n = l.nodes.find((x) => x.id === id);
    const svg = svgRef.current;
    if (!n || !svg) return undefined;
    const el = svg.querySelector<SVGGElement>(`g.nodes > [data-node="${CSS.escape(id)}"]`);
    // the wires that will be re-routed: every driver group touching the node
    const srcs = new Set<string>();
    for (const e of l.edges) if (portNode(e.src) === id || portNode(e.dst) === id) srcs.add(e.src);
    const affected = new Set(l.edges.filter((e) => srcs.has(e.src)).map((e) => e.id));
    const edges: NodeDrag['edges'] = [];
    for (const g of svg.querySelectorAll<SVGGElement>('g.edges > g.edge')) {
      if (!affected.has(g.getAttribute('data-edge')!)) continue;
      const paths = g.querySelectorAll('path');
      edges.push({ el: g, paths, d: paths[0]?.getAttribute('d') ?? '', junctions: Array.from(g.querySelectorAll('circle')) });
    }
    wrapRef.current?.classList.add('dragging-node');
    return { id, ox: n.x, oy: n.y, pos: [n.x, n.y], el, edges, affected, frame: 0 };
  };
  const previewNodeDrag = (nd: NodeDrag) => {
    nd.el?.setAttribute('transform', `translate(${nd.pos[0] - nd.ox},${nd.pos[1] - nd.oy})`);
    const moved = applyManual(layoutRef.current, { [nd.id]: nd.pos });
    const byId = new Map(moved.edges.filter((e) => nd.affected.has(e.id)).map((e) => [e.id, e]));
    for (const x of nd.edges) {
      const e = byId.get(x.el.getAttribute('data-edge')!);
      if (!e) continue;
      const d = edgeD(e);
      x.paths.forEach((p) => p.setAttribute('d', d));
      x.junctions.forEach((c) => (c.style.display = 'none'));
    }
  };
  const endNodeDrag = (nd: NodeDrag, commit: boolean) => {
    cancelAnimationFrame(nd.frame);
    nd.el?.removeAttribute('transform');
    // hand the wires back to React with their original attributes; the commit re-renders the changed ones
    for (const x of nd.edges) {
      x.paths.forEach((p) => p.setAttribute('d', x.d));
      x.junctions.forEach((c) => (c.style.display = ''));
    }
    wrapRef.current?.classList.remove('dragging-node');
    if (commit && (nd.pos[0] !== nd.ox || nd.pos[1] !== nd.oy)) useStore.getState().moveNode(nd.id, nd.pos[0], nd.pos[1]);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as Element).closest('.minimap, .legend')) return;
    const node = e.button === 0 ? (e.target as Element).closest('[data-node]')?.getAttribute('data-node') ?? undefined : undefined;
    drag.current = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId, node };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      wrapRef.current?.setPointerCapture(d.id);
      if (d.node) d.nd = startNodeDrag(d.node);
      if (!d.nd) wrapRef.current?.classList.add('panning');
    }
    if (d.nd) {
      const nd = d.nd;
      const k = viewport.view.k;
      nd.pos = clampPos(nd.ox + (e.clientX - d.sx) / k, nd.oy + (e.clientY - d.sy) / k);
      cancelAnimationFrame(nd.frame);
      nd.frame = requestAnimationFrame(() => previewNodeDrag(nd));
      return;
    }
    d.x = e.clientX;
    d.y = e.clientY;
    viewport.panBy(dx, dy);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    wrapRef.current?.classList.remove('panning');
    if (d?.nd) {
      endNodeDrag(d.nd, true);
      return;
    }
    if (!d || d.moved || e.button !== 0) return;
    const el = e.target as Element;
    const target = el.closest('[data-nets]');
    const nets = target?.getAttribute('data-nets')?.split(' ').filter(Boolean);
    if (nets?.length) {
      if (target!.hasAttribute('data-multi')) useStore.getState().highlightNets(nets, e.ctrlKey || e.metaKey);
      else highlightNet(nets[0], e.ctrlKey || e.metaKey);
      return;
    }
    // block body (not a port): show the instance in the details panel; empty canvas: deselect
    const block = el.closest('[data-block]')?.getAttribute('data-block') ?? undefined;
    useStore.getState().selectBlock(block);
  };
  const onPointerCancel = () => {
    if (drag.current?.nd) endNodeDrag(drag.current.nd, false);
    drag.current = null;
    wrapRef.current?.classList.remove('panning');
  };
  // double-click: bundle -> expand; block -> open its level; block port -> follow the net into it; pin -> follow up
  const onDoubleClick = (e: React.MouseEvent) => {
    const el = e.target as Element;
    const st = useStore.getState();
    const bundle = el.closest('[data-bundle]');
    if (bundle) {
      const key = bundle.getAttribute('data-bundle')!;
      const blockId = bundle.closest('[data-block]')?.getAttribute('data-block');
      st.toggleBundle(blockId ?? PINS_NODE, key);
      return;
    }
    const pin = el.closest('[data-pin]')?.getAttribute('data-pin');
    if (pin) {
      st.followUp(pin);
      return;
    }
    const blockId = el.closest('[data-block]')?.getAttribute('data-block');
    const block = blockId ? data.blocks.get(blockId) : undefined;
    if (!block?.childPath) return;
    const port = el.closest('[data-port]')?.getAttribute('data-port');
    if (!(port && st.followInto(block.id, port))) st.setLevel(block.childPath);
  };

  // right-click: source locations and the usual actions for what is under the pointer
  const [menu, setMenu] = useState<MenuState | undefined>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const host = wrapRef.current;
    if (!host || (e.target as Element).closest('.minimap, .legend')) return;
    const r = host.getBoundingClientRect();
    const m = contextItems(e.target as Element, level, data, project);
    setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, ...m });
  };

  const hasHl = highlights.length > 0;

  // The base layer never changes on highlight (re-styling thousands of dimmed elements is what made
  // big levels sluggish). A veil fades it, and the lit nets are drawn again in a small overlay SVG on
  // its own compositor layer, so the blink animation repaints only that overlay.
  return (
    <div
      className={`diagram-wrap${domains ? ' domains' : ''}`}
      ref={wrapRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <svg ref={svgRef} className="diagram">
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#ced4da" strokeWidth="2" />
          </pattern>
        </defs>
        <g ref={gRef}>
          <BaseLayer
            layout={layout}
            data={data}
            generics={layout.options?.generics}
            paint={paint}
            netColors={netColors}
            regions={showRegions}
          />
        </g>
      </svg>
      {/* both layers stay mounted so showing a highlight does not rebuild the compositor layer tree */}
      <div className={`veil${hasHl ? ' on' : ''}`} />
      <svg ref={ovSvgRef} className="diagram overlay" aria-hidden="true">
        <g ref={ovRef} transform={transformOf(viewport.view)}>
          {hasHl && <HighlightLayer layout={layout} data={data} hlMap={hlMap} generics={layout.options?.generics} paint={paint} />}
          {selectedBlock && <Selection layout={layout} id={selectedBlock} />}
        </g>
      </svg>
      <Minimap layout={layout} />
      {domains && <Legend domains={domains} project={project} />}
      {!menu && <Tooltip host={wrapRef} lookups={tip} />}
      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
    </div>
  );
}

type Project = ReturnType<typeof useStore.getState>['project'];

/** menu entries for the element under a right-click */
function contextItems(el: Element, level: LevelView, data: Lookups, project: Project): { title?: string; items: MenuItem[] } {
  const st = useStore.getState();
  const src = (loc: { file: string; line: number } | undefined, label: string): MenuItem => ({
    label,
    hint: loc ? `${loc.file.split('/').pop()}:${loc.line}` : t('ctx.noSource'),
    action: loc ? () => st.openSource(loc) : undefined,
  });
  const entityLoc = (name: string) => project?.result.design.entities[name.toLowerCase()]?.loc;
  const netItems = (nets: string[]): MenuItem[] => {
    const net = data.nets.get(nets[0]);
    const items: MenuItem[] = [];
    if (nets.length > 1) items.push({ label: t('ctx.highlightAll', { count: nets.length }), action: () => st.highlightNets(nets, false) });
    else if (net) items.push({ label: t('ctx.highlight'), hint: net.name, action: () => st.highlightNet(net.id, false) });
    if (net) items.push(src(net.loc, t('ctx.netSource')));
    return items;
  };

  // a port of a block, or a border pin
  const portEl = el.closest('[data-pid]');
  const blockId = el.closest('[data-block]')?.getAttribute('data-block') ?? undefined;
  const block = blockId ? data.blocks.get(blockId) : undefined;
  if (portEl) {
    const nets = portEl.getAttribute('data-nets')?.split(' ').filter(Boolean) ?? [];
    const ref = portEl.getAttribute('data-port') ?? portEl.closest('[data-pin]')?.getAttribute('data-pin') ?? undefined;
    if (block) {
      const p = ref ? block.ports.find((x) => x.name === ref) : undefined;
      const items: MenuItem[] = [...netItems(nets)];
      if (p) items.push(src(p.loc, t('ctx.portSource')));
      items.push(src(block.loc, t('ctx.instanceSource')));
      if (block.childPath && p) items.push({ label: t('ctx.followInto', { block: block.label }), action: () => st.followInto(block.id, p.name) });
      return { title: p ? `${block.label}.${p.name}` : block.label, items };
    }
    const pin = ref ? data.pins.get(ref) : undefined;
    const items: MenuItem[] = [...netItems(nets)];
    if (pin) {
      items.push(src(pin.loc, t('ctx.portSource')));
      if (hierarchyIndex(project?.result.hierarchy).parent.has(level.path)) items.push({ label: t('ctx.followUp'), action: () => st.followUp(pin.name) });
    }
    return { title: pin?.name ?? ref, items };
  }
  if (block) {
    if (block.kind === 'glue') return { title: glueTitle(block), items: [src(block.loc, t('ctx.glueSource'))] };
    const items: MenuItem[] = [src(block.loc, t('ctx.instanceSource')), src(entityLoc(block.entity), t('ctx.entitySource'))];
    if (block.childPath) items.push({ label: t('ctx.open'), action: () => st.setLevel(block.childPath!) });
    return { title: `${block.label} : ${block.entity}`, items };
  }
  const edge = el.closest('[data-edge]');
  if (edge) {
    const nets = edge.getAttribute('data-nets')?.split(' ').filter(Boolean) ?? [];
    return { title: nets.length > 1 ? `${nets.length} nets` : data.nets.get(nets[0])?.name, items: netItems(nets) };
  }
  return { title: level.entity, items: [src(entityLoc(level.entity), t('ctx.levelSource'))] };
}

function domainColor(project: ReturnType<typeof useStore.getState>['project'], id: string): string {
  return (project && clockDomains(project.result).all.get(id)?.color) ?? '#868e96';
}

function Legend({ domains, project }: { domains: LevelDomains; project: ReturnType<typeof useStore.getState>['project'] }) {
  return (
    <div className="legend">
      <div className="legend-title">{t('legend.title')}</div>
      {domains.used.length ? (
        domains.used.map((d) => (
          <div key={d.id} className="legend-row" title={`${d.level} · ${d.name}`}>
            <span className="sw" style={{ background: domainColor(project, d.id) }} />
            {d.name}
            {d.level.includes('/') && <span className="dim"> · {d.level.split('/').slice(1).join('/')}</span>}
          </div>
        ))
      ) : (
        <div className="dim">{t('legend.none')}</div>
      )}
    </div>
  );
}

interface Lookups {
  blocks: Map<string, BlockNode>;
  pins: Map<string, BlockPort>;
  nets: Map<string, Net>;
  portsByNode: Map<string, DPort[]>;
}

/** outline of the selected block (drawn in the overlay so the base layer stays untouched) */
function Selection({ layout, id }: { layout: DiagramLayout; id: string }) {
  const n = layout.nodes.find((x) => x.id === `b:${id}`);
  if (!n) return null;
  return <rect className="selection" x={n.x - 3} y={n.y - 3} width={n.w + 6} height={n.h + 6} rx={5} />;
}

/** levels with more ports + edges than this preview zooms with CSS (see the viewport effect) */
const BIG_LEVEL = 1500;
const ZOOM_COMMIT_MS = 140;

const transformOf = (v: View) => `translate(${v.x},${v.y}) scale(${v.k})`;

const BaseLayer = memo(function BaseLayer({
  layout,
  data,
  generics,
  paint,
  netColors,
  regions,
}: {
  layout: DiagramLayout;
  data: Lookups;
  generics?: LayoutOptions['generics'];
  paint: Map<string, Paint>;
  netColors: Map<string, string>;
  regions: boolean;
}) {
  return (
    <>
      {regions && (
        <g className="regions">
          {layout.regions.map((r) => (
            <RegionView key={r.id} r={r} />
          ))}
        </g>
      )}
      <g className="frames">
        {layout.frames.map((f) => (
          <FrameView key={f.id} f={f} />
        ))}
      </g>
      <g className="edges">
        {layout.edges.map((e) => (
          <EdgeView key={e.id} e={e} hl={undefined} color={netColors.get(e.net)} />
        ))}
      </g>
      <g className="nodes">
        {layout.nodes.map((n) => {
          const ports = data.portsByNode.get(n.id) ?? EMPTY_PORTS;
          if (n.kind === 'pin')
            return <PinView key={n.id} node={n} port={ports[0]} bp={data.pins.get(n.ref)} hl={undefined} color={netColors.get(ports[0]?.nets[0])} />;
          const block = data.blocks.get(n.ref);
          return block ? (
            <BlockView key={n.id} node={n} block={block} ports={ports} generics={generics} paint={paint.get(block.id)} netColors={netColors} />
          ) : null;
        })}
      </g>
    </>
  );
});

function HighlightLayer({
  layout,
  data,
  hlMap,
  generics,
  paint,
}: {
  layout: DiagramLayout;
  data: Lookups;
  hlMap: Map<string, Hl>;
  generics?: LayoutOptions['generics'];
  paint: Map<string, Paint>;
}) {
  const netsHl = (nets: string[]): Hl => {
    for (let i = nets.length - 1; i >= 0; i--) {
      const h = hlMap.get(nets[i]);
      if (h) return h;
    }
    return undefined;
  };
  const bodies: React.ReactNode[] = [];
  const nodes: React.ReactNode[] = [];
  for (const n of layout.nodes) {
    const lit: DPort[] = [];
    const hls: Hl[] = [];
    for (const p of data.portsByNode.get(n.id) ?? EMPTY_PORTS) {
      const h = netsHl(p.nets);
      if (h) {
        lit.push(p);
        hls.push(h);
      }
    }
    if (!lit.length) continue;
    if (n.kind === 'pin') {
      nodes.push(<PinView key={n.id} node={n} port={lit[0]} bp={data.pins.get(n.ref)} hl={hls[0]} />);
      continue;
    }
    const block = data.blocks.get(n.ref);
    if (!block) continue;
    const pt = paint.get(block.id);
    bodies.push(
      <g key={n.id} className={nodeClass(block)}>
        <BlockBody node={n} block={block} generics={generics} fill={pt?.fill} dots={pt?.dots} />
      </g>,
    );
    nodes.push(<BlockView key={n.id} node={n} block={block} ports={lit} hls={hls} body={false} />);
  }
  return (
    <>
      <g className="touch">{bodies}</g>
      <g className="edges">
        {layout.edges.map((e) => {
          const h = netsHl(e.nets);
          return h ? <EdgeView key={e.id} e={e} hl={h} /> : null;
        })}
      </g>
      <g className="nodes">{nodes}</g>
    </>
  );
}

const EMPTY_PORTS: DPort[] = [];

/** world rect of a block port / pin, used to focus the viewport (a collapsed member focuses its bundle) */
export function portRect(layout: DiagramLayout, block: string, port: string): { x: number; y: number; w: number; h: number } | undefined {
  const inBundle = (p: DPort) => p.ref === port || !!p.bundle?.members.includes(port);
  let node: DNode | undefined;
  let p: DPort | undefined;
  if (block === BOUNDARY) {
    p = layout.ports.find((x) => x.nodeId.startsWith('p:') && inBundle(x));
    node = p && layout.nodes.find((n) => n.id === p!.nodeId);
  } else {
    node = layout.nodes.find((n) => n.id === `b:${block}`);
    p = node && layout.ports.find((x) => x.nodeId === node!.id && inBundle(x));
  }
  if (!node) return undefined;
  if (!p) return { x: node.x, y: node.y, w: node.w, h: node.h };
  return { x: Math.min(p.x, node.x) - 60, y: p.y - 30, w: node.w + 120, h: 60 };
}

/** world rect of a focus target: a port, else a block, else the wires / ports of a net */
export function focusRect(layout: DiagramLayout, f: { block?: string; port?: string; net?: string }) {
  if (f.block) {
    const r = portRect(layout, f.block, f.port ?? '');
    if (r) return r;
  }
  if (!f.net) return undefined;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  };
  for (const e of layout.edges) if (e.nets.includes(f.net)) for (const pl of e.paths) for (const [x, y] of pl) add(x, y);
  if (x0 === Infinity) for (const p of layout.ports) if (p.nets.includes(f.net)) add(p.x, p.y);
  if (x0 === Infinity) return undefined;
  return { x: x0 - 40, y: y0 - 40, w: x1 - x0 + 80, h: y1 - y0 + 80 };
}

export type { Highlight };
