/** Overview of the whole level with the visible area; click or drag to navigate. */
import { memo, useEffect, useRef } from 'react';
import type { DiagramLayout } from '../layout/types';
import { viewport } from './viewport';

const W = 200;
const H = 130;

export const Minimap = memo(function Minimap({ layout }: { layout: DiagramLayout }) {
  const rectRef = useRef<SVGRectElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const lw = Math.max(layout.width, 1);
  const lh = Math.max(layout.height, 1);
  const s = Math.min(W / lw, H / lh);
  const ox = (W - lw * s) / 2;
  const oy = (H - lh * s) / 2;

  useEffect(
    () =>
      viewport.subscribe(() => {
        const r = viewport.visibleWorld();
        const el = rectRef.current;
        if (!el) return;
        const x = Math.max(0, ox + r.x * s);
        const y = Math.max(0, oy + r.y * s);
        const x2 = Math.min(W, ox + (r.x + r.w) * s);
        const y2 = Math.min(H, oy + (r.y + r.h) * s);
        el.setAttribute('x', String(x));
        el.setAttribute('y', String(y));
        el.setAttribute('width', String(Math.max(2, x2 - x)));
        el.setAttribute('height', String(Math.max(2, y2 - y)));
      }),
    [ox, oy, s],
  );

  const dragging = useRef(false);
  const moveTo = (e: React.PointerEvent) => {
    const b = svgRef.current!.getBoundingClientRect();
    const wx = (e.clientX - b.left - ox) / s;
    const wy = (e.clientY - b.top - oy) / s;
    const { k } = viewport.view;
    viewport.set({ k, x: viewport.width / 2 - wx * k, y: viewport.height / 2 - wy * k });
  };

  return (
    <svg
      ref={svgRef}
      className="minimap"
      width={W}
      height={H}
      onPointerDown={(e) => {
        dragging.current = true;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        moveTo(e);
        e.stopPropagation();
      }}
      onPointerMove={(e) => dragging.current && moveTo(e)}
      onPointerUp={() => (dragging.current = false)}
    >
      <g transform={`translate(${ox},${oy}) scale(${s})`}>
        {layout.frames.map((f) => (
          <rect key={f.id} className="mm-frame" x={f.x} y={f.y} width={f.w} height={f.h} />
        ))}
        {layout.nodes.map((n) => (
          <rect key={n.id} className={`mm-node ${n.kind}`} x={n.x} y={n.y} width={n.w} height={n.h} />
        ))}
      </g>
      <rect ref={rectRef} className="mm-view" />
    </svg>
  );
});
