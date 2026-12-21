/**
 * SVG / PNG export of the diagram as it is shown: colours, collapsed bundles, hand placements and
 * highlights included. The live SVG is cloned and the app's style sheet is embedded with its
 * selectors re-rooted, so the file renders the same in any browser or vector editor.
 */
import type { DiagramLayout } from '../layout/types';
import type { Rect } from '../render/viewport';

const NS = 'http://www.w3.org/2000/svg';
const MARGIN = 20;
const BG = '#fcfcfd';
/** canvas limits that hold in every current browser */
const MAX_SIDE = 16384;
const MAX_AREA = 120e6;

export interface SvgExport {
  text: string;
  width: number;
  height: number;
}

/** the CSS of the page with `svg.diagram` / `svg.overlay` re-rooted to the export's groups */
function exportCss(): string {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of Array.from(rules)) out.push(r.cssText);
  }
  return out
    .join('\n')
    .replace(/svg\.diagram\.overlay/g, '.vxo')
    .replace(/svg\.overlay/g, '.vxo')
    .replace(/svg\.diagram:not\(\.overlay\)/g, '.vx')
    .replace(/svg\.diagram/g, '.vx');
}

/** build a standalone SVG of the diagram in `wrap` (the `.diagram-wrap` element) */
export function diagramSvg(wrap: HTMLElement, layout: DiagramLayout, area?: Rect): SvgExport {
  const base = wrap.querySelector('svg.diagram:not(.overlay)');
  const baseG = base?.querySelector(':scope > g');
  if (!base || !baseG) throw new Error('no diagram');
  const box = area ?? { x: -MARGIN, y: -MARGIN, w: layout.width + 2 * MARGIN, h: layout.height + 2 * MARGIN };
  const width = Math.max(1, Math.round(box.w));
  const height = Math.max(1, Math.round(box.h));

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('xmlns', NS);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
  const style = document.createElementNS(NS, 'style');
  style.textContent = exportCss();
  svg.appendChild(style);
  const defs = base.querySelector('defs');
  if (defs) svg.appendChild(defs.cloneNode(true));
  const bg = document.createElementNS(NS, 'rect');
  Object.entries({ x: box.x, y: box.y, width: box.w, height: box.h, fill: BG }).forEach(([k, v]) => bg.setAttribute(k, String(v)));
  svg.appendChild(bg);

  // the wrapper classes (clock-domain mode...) carry over to a group around everything
  const root = document.createElementNS(NS, 'g');
  root.setAttribute('class', `vx ${wrap.className.replace(/\b(panning|dragging-node|lod-low)\b/g, '')}`.trim());
  for (const c of Array.from(baseG.childNodes)) root.appendChild(c.cloneNode(true));
  svg.appendChild(root);

  // highlights: the veil, then the lit nets on top
  const veil = wrap.querySelector('.veil.on');
  const ovG = wrap.querySelector('svg.overlay > g');
  if (veil && ovG?.childNodes.length) {
    const v = document.createElementNS(NS, 'rect');
    Object.entries({ x: box.x, y: box.y, width: box.w, height: box.h, fill: getComputedStyle(veil).backgroundColor }).forEach(([k, val]) =>
      v.setAttribute(k, String(val)),
    );
    root.appendChild(v);
    const ov = document.createElementNS(NS, 'g');
    ov.setAttribute('class', 'vxo');
    for (const c of Array.from(ovG.childNodes)) ov.appendChild(c.cloneNode(true));
    ov.querySelectorAll('.selection').forEach((e) => e.remove());
    root.appendChild(ov);
  }
  // a still picture: no blinking
  svg.querySelectorAll('.blink-a, .blink-b').forEach((e) => e.classList.remove('blink-a', 'blink-b'));

  const text = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
  return { text, width, height };
}

/** render an exported SVG to PNG; `scale` is the wanted pixel ratio (reduced to fit canvas limits) */
export async function svgToPng(svg: SvgExport, scale = 2): Promise<{ blob: Blob; scale: number }> {
  const s = Math.min(scale, MAX_SIDE / svg.width, MAX_SIDE / svg.height, Math.sqrt(MAX_AREA / (svg.width * svg.height)));
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.text);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(svg.width * s));
  canvas.height = Math.max(1, Math.floor(svg.height * s));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2D canvas');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('PNG encoding failed');
  return { blob, scale: s };
}
