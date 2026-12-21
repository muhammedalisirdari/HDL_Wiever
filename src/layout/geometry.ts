/** Shared geometry and font constants for layout (sizes fed to ELK) and render. */

export const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export type FontRole = 'title' | 'sub' | 'port' | 'label' | 'glue' | 'pin' | 'frame' | 'generic';

export const FONTS: Record<FontRole, { size: number; weight: number; style: 'normal' | 'italic'; css: string }> = {
  title: mk(12, 600),
  sub: mk(11, 400, 'italic'),
  port: mk(11, 400),
  label: mk(10.5, 400),
  glue: mk(10, 400),
  pin: mk(11, 500),
  frame: mk(11, 600),
  generic: mk(10, 400),
};

function mk(size: number, weight: number, style: 'normal' | 'italic' = 'normal') {
  return { size, weight, style, css: `${style} ${weight} ${size}px ${FONT_FAMILY}` };
}

/** average glyph width / font size, used when no canvas is available (tests, CLI) */
const APPROX_EM: Record<FontRole, number> = {
  title: 0.6,
  sub: 0.55,
  port: 0.56,
  label: 0.56,
  glue: 0.56,
  pin: 0.58,
  frame: 0.6,
  generic: 0.56,
};

export type Measure = (text: string, role: FontRole) => number;

export const approxMeasure: Measure = (text, role) => Math.ceil(text.length * FONTS[role].size * APPROX_EM[role]);

/** canvas-based measurement with cache (browser main thread) */
export function canvasMeasure(): Measure {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : undefined;
  const ctx = canvas?.getContext('2d');
  if (!ctx) return approxMeasure;
  const cache = new Map<string, number>();
  return (text, role) => {
    const k = role + '\u0000' + text;
    let w = cache.get(k);
    if (w === undefined) {
      ctx.font = FONTS[role].css;
      w = Math.ceil(ctx.measureText(text).width);
      cache.set(k, w);
    }
    return w;
  };
}

export const G = {
  /** block: two header lines (instance label, entity name) */
  headerH: 36,
  pitch: 18,
  portSize: 8,
  padBottom: 6,
  padX: 8,
  minBlockW: 110,
  /** gap between left and right port names inside a block */
  innerGap: 24,
  /** extra space between port groups (clock / reset, interfaces, rest) */
  groupGap: 6,
  glue: { headerH: 16, pitch: 14, padBottom: 4, minW: 54 },
  pin: { h: 20, padX: 10, tip: 9 },
  labelH: 13,
  maxLabelChars: 42,
  frame: { padTop: 28, pad: 14 },
  /** interface background region around blocks */
  region: { pad: 12, padTop: 22 },
  /** generic rows between the block header and the ports */
  generic: { pitch: 13, padTop: 3, padBottom: 3, maxChars: 34 },
};
