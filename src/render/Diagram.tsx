/**
 * SVG block diagram of one level. Geometry comes from DiagramLayout; semantics (names,
 * directions, ties) from the LevelView. Pan/zoom is applied imperatively (viewport.ts);
 * highlight changes only re-render the memoized elements whose color changed.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import type { BlockNode, BlockPort, LevelView } from '../model/types';
import type { DEdge, DFrame, DiagramLayout, DNode, DPort } from '../layout/types';
import { G } from '../layout/geometry';
import { glueTitle } from '../layout/buildElkGraph';
import { t } from '../i18n';
import { useStore, type Highlight } from '../store/store';
import { viewport, type View } from './viewport';
import { Minimap } from './Minimap';

type Hl = { color: string; blink: string } | undefined;

const pathD = (pts: [number, number][]) => 'M' + pts.map((p) => `${round(p[0])},${round(p[1])}`).join('L');
const round = (v: number) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- edges

const EdgeView = memo(function EdgeView({ e, hl }: { e: DEdge; hl: Hl }) {
  const d = e.paths.map(pathD).join(' ');
  return (
    <g
      className={`edge ${e.isBus ? 'bus' : 'bit'}${hl ? ` hl ${hl.blink}` : ''}`}
      data-nets={e.net}
      style={hl ? ({ '--hl': hl.color } as React.CSSProperties) : undefined}
    >
      <path className="hit" d={d} />
      <path className="vis" d={d} />
      {e.junctions.map(([x, y], i) => (
        <circle key={i} className="junction" cx={x} cy={y} r={e.isBus ? 3 : 2.2} />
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
  const s = 3.5;
  let glyph: React.ReactNode;
  if (p.dir === 'inout' || p.dir === 'linkage') {
    const cx = (bx + ox) / 2;
    glyph = <path className="glyph" d={`M${cx - 4},${y}L${cx},${y - s}L${cx + 4},${y}L${cx},${y + s}Z`} />;
  } else if (p.side === 'W') {
    glyph = <path className="glyph" d={`M${bx - 6},${y - s}L${bx},${y}L${bx - 6},${y + s}Z`} />;
  } else {
    glyph = (
      <path className={`glyph${p.dir === 'buffer' ? ' hollow' : ''}`} d={`M${bx},${y - s}L${bx + 6},${y}L${bx},${y + s}Z`} />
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
  bp,
  node,
  glue,
  hl,
}: {
  p: DPort;
  bp?: BlockPort;
  node: DNode;
  glue: boolean;
  hl: Hl;
}) {
  const inner = p.side === 'W' ? node.x + (glue ? 4 : G.padX) : node.x + node.w - (glue ? 4 : G.padX);
  // generous click target: the port row from the block's middle out to the net label
  const mid = node.x + node.w / 2;
  const outer = p.side === 'W' ? Math.min(p.x, p.label?.x ?? p.x) : Math.max(p.x, p.label ? p.label.x + p.label.w : p.x);
  const rowH = (glue ? G.glue.pitch : G.pitch) - 2;
  const hx = p.side === 'W' ? outer : mid;
  const hw = p.side === 'W' ? mid - outer : outer - mid;
  const cls = `port ${p.side} ${p.isBus ? 'bus' : 'bit'}${p.tie ? ` tied ${p.tie.kind}` : ''}${hl ? ` hl ${hl.blink}` : ''}`;
  return (
    <g className={cls} data-nets={p.nets.join(' ') || undefined} style={hl ? ({ '--hl': hl.color } as React.CSSProperties) : undefined}>
      <title>{portTitle(bp)}</title>
      <rect className="phit" x={hx} y={p.y - rowH / 2 - 2} width={Math.max(0, hw)} height={rowH} />
      <PortGlyph p={p} nodeX={node.x} nodeW={node.w} />
      <text className={glue ? 'gname' : 'pname'} x={inner} y={p.y + 3.8} textAnchor={p.side === 'W' ? 'start' : 'end'}>
        {p.name}
      </text>
      <TieMark p={p} />
      {p.label && (
        <text className={`plabel${p.tie ? ' tietext' : ''}`} x={p.label.x} y={p.label.y + 10}>
          {p.label.text}
          {p.label.width && <tspan className="pwidth"> {p.label.width}</tspan>}
        </text>
      )}
    </g>
  );
});

function portTitle(bp?: BlockPort): string {
  if (!bp) return '';
  const parts = [`${bp.name} : ${bp.dir} ${bp.type}`];
  if (bp.widthLabel) parts.push(`width ${bp.widthLabel}${bp.width ? ` (${bp.width} bits)` : ''}`);
  if (bp.default !== undefined) parts.push(`default ${bp.default}`);
  if (bp.comment) parts.push(`-- ${bp.comment}`);
  if (bp.actuals.length) parts.push(`=> ${bp.actuals.join(', ')}`);
  if (bp.loc) parts.push(`${bp.loc.file}:${bp.loc.line}`);
  return parts.join('\n');
}

// ---------------------------------------------------------------- nodes

const BlockBody = memo(function BlockBody({ node, block }: { node: DNode; block: BlockNode }) {
  const glue = block.kind === 'glue';
  const sub = block.arch ? `${block.entity} (${block.arch})` : block.entity;
  return (
    <g className="body">
      <title>
        {glue
          ? `${block.label ? block.label + ': ' : ''}${block.text ?? block.entity}${block.loc ? `\n${block.loc.file}:${block.loc.line}` : ''}`
          : `${block.label} : ${sub}${block.isBlackBox ? ` (${t('level.blackBox')})` : ''}${block.loc ? `\n${block.loc.file}:${block.loc.line}` : ''}`}
      </title>
      <rect className="frame-rect" x={node.x} y={node.y} width={node.w} height={node.h} rx={glue ? 2 : 3} />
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
        </>
      )}
    </g>
  );
});

const nodeClass = (block: BlockNode) => `node ${block.kind === 'glue' ? 'glue' : 'block'}${block.isBlackBox ? ' blackbox' : ''}`;

/** a block with its ports; `ports` may be a subset (the highlight layer passes only the lit ones) */
const BlockView = memo(function BlockView({
  node,
  block,
  ports,
  hls,
  body = true,
}: {
  node: DNode;
  block: BlockNode;
  ports: DPort[];
  hls?: Hl[];
  body?: boolean;
}) {
  const glue = block.kind === 'glue';
  const bpByName = new Map(block.ports.map((p) => [p.name, p]));
  return (
    <g className={nodeClass(block)} data-block={block.id}>
      {body && <BlockBody node={node} block={block} />}
      {ports.map((p, i) => (
        <BlockPortView key={p.id} p={p} bp={bpByName.get(p.name)} node={node} glue={glue} hl={hls?.[i]} />
      ))}
    </g>
  );
});

const PinView = memo(function PinView({ node, port, bp, hl }: { node: DNode; port?: DPort; bp?: BlockPort; hl: Hl }) {
  const { x, y, w, h } = node;
  const tip = G.pin.tip;
  const m = y + h / 2;
  let d: string;
  if (node.dir === 'inout' || node.dir === 'linkage')
    d = `M${x},${m}L${x + tip},${y}L${x + w - tip},${y}L${x + w},${m}L${x + w - tip},${y + h}L${x + tip},${y + h}Z`;
  else d = `M${x},${y}L${x + w - tip},${y}L${x + w},${m}L${x + w - tip},${y + h}L${x},${y + h}Z`;
  const text = bp?.isBus && bp.widthLabel ? bp.widthLabel : '';
  const textX = node.dir === 'inout' ? x + w / 2 : x + (w - tip) / 2;
  return (
    <g
      className={`node pin ${node.dir}${hl ? ` hl ${hl.blink}` : ''}`}
      data-nets={port?.nets.join(' ') || undefined}
      style={hl ? ({ '--hl': hl.color } as React.CSSProperties) : undefined}
    >
      <title>{portTitle(bp)}</title>
      <path className="pinshape" d={d} />
      <text className="pinname" x={textX} y={m + 3.8} textAnchor="middle">
        {node.ref}
        {text && <tspan className="pwidth"> {text}</tspan>}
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

// ---------------------------------------------------------------- diagram

export function Diagram({ layout, level }: { layout: DiagramLayout; level: LevelView }) {
  const highlights = useStore((s) => s.highlights);
  const highlightNet = useStore((s) => s.highlightNet);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const ovRef = useRef<SVGGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // static lookups for this layout
  const data = useMemo(() => {
    const blocks = new Map(level.blocks.map((b) => [b.id, b]));
    const pins = new Map(level.ports.map((p) => [p.name, p]));
    const portsByNode = new Map<string, DPort[]>();
    for (const p of layout.ports) {
      const l = portsByNode.get(p.nodeId) ?? [];
      l.push(p);
      portsByNode.set(p.nodeId, l);
    }
    return { blocks, pins, portsByNode };
  }, [layout, level]);

  const hlMap = useMemo(() => {
    const m = new Map<string, Hl>();
    for (const h of highlights) m.set(h.net, { color: h.color, blink: h.seq % 2 ? 'blink-a' : 'blink-b' });
    return m;
  }, [highlights]);

  // fit when a new level is shown
  const fittedFor = useRef<string>('');
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    viewport.setSize(el.clientWidth, el.clientHeight);
    if (fittedFor.current !== layout.path) {
      fittedFor.current = layout.path;
      viewport.fit({ x: 0, y: 0, w: layout.width, h: layout.height });
    }
  }, [layout]);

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

  const drag = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as Element).closest('.minimap')) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      wrapRef.current?.setPointerCapture(d.id);
      wrapRef.current?.classList.add('panning');
    }
    d.x = e.clientX;
    d.y = e.clientY;
    viewport.panBy(dx, dy);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    wrapRef.current?.classList.remove('panning');
    if (!d || d.moved) return;
    const target = (e.target as Element).closest('[data-nets]');
    const nets = target?.getAttribute('data-nets')?.split(' ').filter(Boolean);
    if (nets?.length) highlightNet(nets[0], e.ctrlKey || e.metaKey);
  };

  const hasHl = highlights.length > 0;

  // The base layer never changes on highlight (re-styling thousands of dimmed elements is what made
  // big levels sluggish). A veil fades it, and the lit nets are drawn again in a small overlay SVG on
  // its own compositor layer, so the blink animation repaints only that overlay.
  return (
    <div
      className="diagram-wrap"
      ref={wrapRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
    >
      <svg ref={svgRef} className="diagram">
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#ced4da" strokeWidth="2" />
          </pattern>
        </defs>
        <g ref={gRef}>
          <BaseLayer layout={layout} data={data} />
        </g>
      </svg>
      {/* both layers stay mounted so showing a highlight does not rebuild the compositor layer tree */}
      <div className={`veil${hasHl ? ' on' : ''}`} />
      <svg ref={ovSvgRef} className="diagram overlay" aria-hidden="true">
        <g ref={ovRef} transform={transformOf(viewport.view)}>
          {hasHl && <HighlightLayer layout={layout} data={data} hlMap={hlMap} />}
        </g>
      </svg>
      <Minimap layout={layout} />
    </div>
  );
}

interface Lookups {
  blocks: Map<string, BlockNode>;
  pins: Map<string, BlockPort>;
  portsByNode: Map<string, DPort[]>;
}

/** levels with more ports + edges than this preview zooms with CSS (see the viewport effect) */
const BIG_LEVEL = 1500;
const ZOOM_COMMIT_MS = 140;

const transformOf = (v: View) => `translate(${v.x},${v.y}) scale(${v.k})`;

const BaseLayer = memo(function BaseLayer({ layout, data }: { layout: DiagramLayout; data: Lookups }) {
  return (
    <>
      <g className="frames">
        {layout.frames.map((f) => (
          <FrameView key={f.id} f={f} />
        ))}
      </g>
      <g className="edges">
        {layout.edges.map((e) => (
          <EdgeView key={e.id} e={e} hl={undefined} />
        ))}
      </g>
      <g className="nodes">
        {layout.nodes.map((n) => {
          const ports = data.portsByNode.get(n.id) ?? EMPTY_PORTS;
          if (n.kind === 'pin') return <PinView key={n.id} node={n} port={ports[0]} bp={data.pins.get(n.ref)} hl={undefined} />;
          const block = data.blocks.get(n.ref);
          return block ? <BlockView key={n.id} node={n} block={block} ports={ports} /> : null;
        })}
      </g>
    </>
  );
});

function HighlightLayer({ layout, data, hlMap }: { layout: DiagramLayout; data: Lookups; hlMap: Map<string, Hl> }) {
  const portHl = (p: DPort): Hl => {
    for (let i = p.nets.length - 1; i >= 0; i--) {
      const h = hlMap.get(p.nets[i]);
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
      const h = portHl(p);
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
    bodies.push(
      <g key={n.id} className={nodeClass(block)}>
        <BlockBody node={n} block={block} />
      </g>,
    );
    nodes.push(<BlockView key={n.id} node={n} block={block} ports={lit} hls={hls} body={false} />);
  }
  return (
    <>
      <g className="touch">{bodies}</g>
      <g className="edges">
        {layout.edges.map((e) => {
          const h = hlMap.get(e.net);
          return h ? <EdgeView key={e.id} e={e} hl={h} /> : null;
        })}
      </g>
      <g className="nodes">{nodes}</g>
    </>
  );
}

const EMPTY_PORTS: DPort[] = [];


/** world rect of a block port / pin, used to focus the viewport */
export function portRect(layout: DiagramLayout, block: string, port: string): { x: number; y: number; w: number; h: number } | undefined {
  const nid = block === '@boundary' ? `p:${port}` : `b:${block}`;
  const node = layout.nodes.find((n) => n.id === nid);
  if (!node) return undefined;
  const p = layout.ports.find((x) => x.nodeId === nid && x.name === port);
  if (!p) return { x: node.x, y: node.y, w: node.w, h: node.h };
  return { x: Math.min(p.x, node.x) - 60, y: p.y - 30, w: node.w + 120, h: 60 };
}

export type { Highlight };
