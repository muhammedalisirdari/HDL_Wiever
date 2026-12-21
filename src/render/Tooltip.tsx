/**
 * Hover tooltip for the diagram (replaces SVG <title>, which would add thousands of nodes and only
 * shows plain text). Resolved by event delegation on the diagram wrapper from data-* attributes.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BlockNode, BlockPort, LevelView, Net } from '../model/types';
import type { DPort } from '../layout/types';
import { BUNDLE_LABEL } from '../layout/rules';
import { t } from '../i18n';

export interface TipLine {
  text: string;
  cls?: 'head' | 'dim' | 'hint' | 'mono' | 'warn';
}

export interface TipLookups {
  level: LevelView;
  blocks: Map<string, BlockNode>;
  pins: Map<string, BlockPort>;
  nets: Map<string, Net>;
  /** label of the instance one level up, when there is a parent level */
  parentLabel?: string;
  /** layout ports by id (bundles, flags, interface groups) */
  ports?: Map<string, DPort>;
}

/** extra lines for a drawn port: its interface group, label-only connection */
function portExtras(dp: DPort | undefined): TipLine[] {
  const out: TipLine[] = [];
  if (dp?.group && !dp.bundle) out.push({ text: t('tip.group', { name: dp.group }), cls: 'dim' });
  if (dp?.flag) out.push({ text: t('tip.flag'), cls: 'dim' });
  return out;
}

function bundleLines(dp: DPort, d: TipLookups): TipLine[] {
  const b = dp.bundle!;
  const out: TipLine[] = [{ text: t('tip.bundle', { name: b.name, kind: BUNDLE_LABEL[b.kind], count: b.members.length }), cls: 'head' }];
  const names = dp.nets.map((n) => d.nets.get(n)?.name ?? n);
  out.push({ text: names.slice(0, 10).join(', ') + (names.length > 10 ? ` … +${names.length - 10}` : ''), cls: 'mono' });
  out.push({ text: t('tip.bundleHint'), cls: 'hint' });
  return out;
}

const loc = (l?: { file: string; line: number }) => (l ? `${l.file}:${l.line}` : undefined);

export function portLines(bp: BlockPort): TipLine[] {
  const out: TipLine[] = [{ text: `${bp.name} : ${bp.dir} ${bp.type}`, cls: 'head' }];
  if (bp.widthLabel) out.push({ text: `${bp.widthLabel}${bp.width ? `  (${bp.width} bit)` : ''}`, cls: 'mono' });
  if (bp.comment) out.push({ text: `-- ${bp.comment}`, cls: 'dim' });
  if (bp.tie) out.push({ text: bp.tie.kind === 'unconnected' ? t('net.noDriver') : `=> ${bp.tie.text}`, cls: bp.tie.kind === 'constant' ? 'mono' : 'warn' });
  else if (bp.actuals.length) out.push({ text: `=> ${bp.actuals.join(', ')}`, cls: 'mono' });
  if (bp.default !== undefined) out.push({ text: `${t('tip.default')} ${bp.default}`, cls: 'dim' });
  const l = loc(bp.loc);
  if (l) out.push({ text: l, cls: 'dim' });
  return out;
}

export function blockLines(b: BlockNode): TipLine[] {
  if (b.kind === 'glue') {
    const out: TipLine[] = [{ text: b.label ? `${b.label} : ${b.entity}` : b.entity, cls: 'head' }];
    if (b.text) out.push({ text: b.text.length > 160 ? b.text.slice(0, 159) + '…' : b.text, cls: 'mono' });
    if (b.clocks?.length) out.push({ text: `${t('block.clocks')}: ${b.clocks.join(', ')}`, cls: 'dim' });
    const l = loc(b.loc);
    if (l) out.push({ text: l, cls: 'dim' });
    return out;
  }
  const out: TipLine[] = [{ text: `${b.label} : ${b.arch ? `${b.entity} (${b.arch})` : b.entity}`, cls: 'head' }];
  if (b.isBlackBox) out.push({ text: t('level.blackBox'), cls: 'warn' });
  for (const g of b.generics.slice(0, 8))
    out.push({ text: `${g.name} = ${g.missing ? '?' : g.text}${g.isDefault ? `  (${t('generics.default')})` : ''}`, cls: g.isDefault ? 'dim' : 'mono' });
  if (b.generics.length > 8) out.push({ text: `… +${b.generics.length - 8}`, cls: 'dim' });
  const l = loc(b.loc);
  if (l) out.push({ text: l, cls: 'dim' });
  if (b.childPath) out.push({ text: t('tip.dblEnter'), cls: 'hint' });
  return out;
}

export function netLines(n: Net): TipLine[] {
  const out: TipLine[] = [{ text: `${n.name} : ${n.type || '—'}`, cls: 'head' }];
  if (n.widthLabel) out.push({ text: `${n.widthLabel}${n.width ? `  (${n.width} bit)` : ''}`, cls: 'mono' });
  const drivers = n.connections.filter((c) => c.role !== 'load').length;
  const loads = n.connections.filter((c) => c.role === 'load').length;
  out.push({ text: t('tip.drivers', { drivers, loads }), cls: drivers ? 'dim' : 'warn' });
  if (n.comment) out.push({ text: `-- ${n.comment}`, cls: 'dim' });
  return out;
}

/** tooltip lines for the element under the pointer, if any */
export function tipFor(target: Element, d: TipLookups): TipLine[] | undefined {
  const pidEl = target.closest('[data-pid]');
  const dp = pidEl ? d.ports?.get(pidEl.getAttribute('data-pid')!) : undefined;
  if (dp?.bundle) return bundleLines(dp, d);
  const pin = target.closest('[data-pin]');
  if (pin) {
    const bp = d.pins.get(pin.getAttribute('data-pin')!);
    if (!bp) return undefined;
    const lines = [...portLines(bp), ...portExtras(dp)];
    if (d.parentLabel) lines.push({ text: t('tip.dblFollowUp', { block: d.parentLabel }), cls: 'hint' });
    return lines;
  }
  const blockEl = target.closest('[data-block]');
  const block = blockEl ? d.blocks.get(blockEl.getAttribute('data-block')!) : undefined;
  const portEl = target.closest('[data-port]');
  if (block && portEl) {
    const bp = block.ports.find((p) => p.name === portEl.getAttribute('data-port'));
    if (!bp) return undefined;
    const lines = [...portLines(bp), ...portExtras(dp)];
    if (block.childPath) lines.push({ text: t('tip.dblFollowIn', { block: block.label }), cls: 'hint' });
    return lines;
  }
  if (block) return [...blockLines(block), { text: t('tip.drag'), cls: 'hint' }];
  const edge = target.closest('.edge[data-nets]');
  if (edge) {
    const ids = edge.getAttribute('data-nets')!.split(' ');
    if (ids.length > 1) {
      const names = ids.map((n) => d.nets.get(n)?.name ?? n);
      return [
        { text: `${ids.length} nets`, cls: 'head' },
        { text: names.slice(0, 10).join(', ') + (names.length > 10 ? ` … +${names.length - 10}` : ''), cls: 'mono' },
      ];
    }
    const n = d.nets.get(ids[0]);
    return n ? netLines(n) : undefined;
  }
  const region = target.closest('[data-region]');
  if (region) return [{ text: t('tip.region', { label: region.querySelector('text')?.textContent ?? '' }), cls: 'dim' }];
  return undefined;
}

const DELAY_MS = 450;

/** listens on `host` (the diagram wrapper) and shows a tooltip near the pointer */
export function Tooltip({ host, lookups }: { host: React.RefObject<HTMLElement | null>; lookups: TipLookups }) {
  const [lines, setLines] = useState<TipLine[] | undefined>();
  const boxRef = useRef<HTMLDivElement>(null);
  const lookRef = useRef(lookups);
  lookRef.current = lookups;
  const posRef = useRef({ x: 0, y: 0 });

  const place = () => {
    const box = boxRef.current;
    const el = host.current;
    if (!box || !el) return;
    const r = el.getBoundingClientRect();
    const pos = posRef.current;
    let x = pos.x - r.left + 14;
    let y = pos.y - r.top + 16;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    if (x + w > r.width - 4) x = Math.max(4, pos.x - r.left - w - 10);
    if (y + h > r.height - 4) y = Math.max(4, pos.y - r.top - h - 10);
    box.style.transform = `translate(${x}px,${y}px)`;
  };
  const placeRef = useRef(place);
  placeRef.current = place;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let timer = 0;
    let current: Element | null = null;
    const hide = () => {
      window.clearTimeout(timer);
      timer = 0;
      current = null;
      setLines(undefined);
    };
    const onOver = (e: PointerEvent) => {
      if (e.buttons) return;
      const target = e.target as Element;
      if (target === current) return;
      current = target;
      window.clearTimeout(timer);
      setLines(undefined);
      timer = window.setTimeout(() => {
        const l = current && tipFor(current, lookRef.current);
        setLines(l?.length ? l : undefined);
      }, DELAY_MS);
    };
    const onMove = (e: PointerEvent) => {
      posRef.current = { x: e.clientX, y: e.clientY };
      if (boxRef.current) placeRef.current();
    };
    el.addEventListener('pointerover', onOver);
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerdown', hide);
    el.addEventListener('pointerleave', hide);
    el.addEventListener('wheel', hide, { passive: true });
    return () => {
      hide();
      el.removeEventListener('pointerover', onOver);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', hide);
      el.removeEventListener('pointerleave', hide);
      el.removeEventListener('wheel', hide);
    };
  }, [host]);

  // position once rendered: the size is known only after the lines are in the DOM
  useLayoutEffect(() => {
    if (lines) placeRef.current();
  }, [lines]);

  if (!lines) return null;
  return (
    <div className="tooltip" ref={boxRef} role="tooltip">
      {lines.map((l, i) => (
        <div key={i} className={l.cls}>
          {l.text}
        </div>
      ))}
    </div>
  );
}
