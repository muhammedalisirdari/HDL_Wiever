/** Structural checks on one level view (feeds the Problems panel). */
import type { Diagnostic, LevelView } from '../model/types';

const BOUNDARY = '@boundary';

export function analyzeLevel(lv: LevelView): Diagnostic[] {
  const out: Diagnostic[] = [];
  const where = `${lv.entity}${lv.arch ? '(' + lv.arch + ')' : ''}`;
  const inactiveFrames = new Set(lv.frames.filter((f) => f.inactive).map((f) => f.id));
  const blocks = new Map(lv.blocks.map((b) => [b.id, b]));
  const activeBlock = (id: string) => {
    if (id === BOUNDARY) return true;
    const b = blocks.get(id);
    return !!b && !(b.frameId && inactiveFrames.has(b.frameId));
  };

  // open / unconnected inputs
  for (const b of lv.blocks) {
    if (b.kind !== 'instance' || !activeBlock(b.id)) continue;
    for (const p of b.ports) {
      if (p.dir !== 'in' || !p.tie) continue;
      if (p.tie.kind === 'open' || p.tie.kind === 'unconnected') {
        const hasDefault = p.default !== undefined;
        out.push({
          severity: hasDefault ? 'info' : 'warning',
          code: p.tie.kind === 'open' ? 'open-input' : 'unconnected-input',
          message: `${where}: input port '${p.name}' of '${b.label}' is ${p.tie.kind === 'open' ? 'open' : 'not associated'}${
            hasDefault ? ` (default ${p.default})` : ''
          }`,
          loc: b.loc,
          target: { path: lv.path, block: b.id, port: p.name },
        });
      }
    }
  }

  for (const n of lv.nets) {
    const conns = n.connections.filter((c) => activeBlock(c.block));
    const drivers = conns.filter((c) => c.role === 'driver');
    const bidir = conns.filter((c) => c.role === 'bidir');
    const loads = conns.filter((c) => c.role === 'load');
    if (n.kind === 'signal' && conns.length === 0) {
      out.push({ severity: 'info', code: 'unused-signal', message: `${where}: signal '${n.name}' is never used`, loc: n.loc, target: { path: lv.path, net: n.id } });
      continue;
    }
    if (!drivers.length && !bidir.length && (loads.length || n.kind === 'port')) {
      const isOutPort = n.kind === 'port' && loads.some((c) => c.block === BOUNDARY);
      if (n.kind === 'signal' || isOutPort) {
        out.push({
          severity: 'warning',
          code: 'undriven-signal',
          message: `${where}: ${n.kind === 'port' ? 'output port' : 'signal'} '${n.name}' has no driver`,
          loc: n.loc,
          target: { path: lv.path, net: n.id },
        });
      }
    }
    const full = drivers.filter((c) => !c.partial);
    const fullBlocks = new Set(full.map((c) => c.block));
    if (fullBlocks.size > 1) {
      out.push({
        severity: 'warning',
        code: 'multiple-drivers',
        message: `${where}: '${n.name}' is driven by ${fullBlocks.size} sources (${[...fullBlocks]
          .map((b) => (b === BOUNDARY ? 'port' : blocks.get(b)?.label || b))
          .join(', ')})`,
        loc: n.loc,
        target: { path: lv.path, net: n.id },
      });
    }
  }
  return out;
}
