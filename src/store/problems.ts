/**
 * Everything the Problems panel lists: parse and binding diagnostics, structural checks of every
 * level, and clock-domain-crossing hints. Each problem knows its source line and, where it can,
 * the level / block / net it belongs to, so the panel can jump to it.
 */
import type { ElaborationResult } from '../elaborate';
import { BOUNDARY } from '../elaborate';
import type { DiagnosticCode, DiagnosticTarget, Severity, SourceLoc } from '../model/types';
import { clockDomains } from './domains';

export type ProblemCode = DiagnosticCode | 'cdc-hint';
export type ProblemCategory = 'parse' | 'binding' | 'connectivity' | 'cdc';

export interface Problem {
  id: number;
  severity: Severity;
  code: ProblemCode;
  category: ProblemCategory;
  message: string;
  loc?: SourceLoc;
  target?: DiagnosticTarget;
}

const CATEGORY: Record<ProblemCode, ProblemCategory> = {
  'parse-error': 'parse',
  'parse-skipped': 'parse',
  configuration: 'parse',
  'duplicate-unit': 'binding',
  'entity-not-found': 'binding',
  'architecture-not-found': 'binding',
  'multiple-architectures': 'binding',
  'component-mismatch': 'binding',
  'unknown-formal': 'binding',
  'positional-overflow': 'binding',
  'recursion-limit': 'binding',
  'no-top': 'binding',
  'open-input': 'connectivity',
  'unconnected-input': 'connectivity',
  'undriven-signal': 'connectivity',
  'multiple-drivers': 'connectivity',
  'unused-signal': 'connectivity',
  'cdc-hint': 'cdc',
};

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

const locKey = (l: SourceLoc) => `${l.file}:${l.line}:${l.col}`;

const cache = new WeakMap<ElaborationResult, Problem[]>();

/** all problems of an elaborated design, errors first, then by file and line */
export function collectProblems(result: ElaborationResult): Problem[] {
  const hit = cache.get(result);
  if (hit) return hit;

  // instance source location -> the block it became (first level that has it)
  const blockAt = new Map<string, DiagnosticTarget>();
  const paths = Object.keys(result.levels).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  for (const path of paths)
    for (const b of result.levels[path].blocks)
      if (b.loc && !blockAt.has(locKey(b.loc))) blockAt.set(locKey(b.loc), { path, block: b.id });

  const out: Omit<Problem, 'id'>[] = [];
  for (const d of result.design.diagnostics) {
    const target = d.target ?? (d.loc ? blockAt.get(locKey(d.loc)) : undefined);
    out.push({ severity: d.severity, code: d.code, category: CATEGORY[d.code] ?? 'binding', message: d.message, loc: d.loc, target });
  }
  out.push(...cdcHints(result, paths));

  const seen = new Set<string>();
  const list: Problem[] = [];
  for (const p of out) {
    const k = `${p.code}|${p.message}|${p.loc ? locKey(p.loc) : ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    list.push({ ...p, id: list.length });
  }
  list.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.loc?.file ?? '~').localeCompare(b.loc?.file ?? '~') ||
      (a.loc?.line ?? 0) - (b.loc?.line ?? 0) ||
      a.id - b.id,
  );
  cache.set(result, list);
  return list;
}

/**
 * A data net whose driver runs in one clock domain and that is read by a block clocked only by
 * other clocks. Blocks with several clocks (synchronisers, async FIFOs) are taken to handle it.
 */
function cdcHints(result: ElaborationResult, paths: string[]): Omit<Problem, 'id'>[] {
  const domains = clockDomains(result);
  if (domains.all.size < 2) return [];
  const name = (id: string) => domains.all.get(id)?.name ?? id;
  const out: Omit<Problem, 'id'>[] = [];
  for (const path of paths) {
    const lv = result.levels[path];
    const ld = domains.level(path);
    const blocks = new Map(lv.blocks.map((b) => [b.id, b]));
    for (const n of lv.nets) {
      if (n.isClock || n.isReset) continue;
      const from = ld.net.get(n.id);
      if (!from) continue;
      for (const c of n.connections) {
        if (c.role !== 'load' || c.block === BOUNDARY) continue;
        const to = ld.block.get(c.block);
        if (!to?.length || to.includes(from)) continue;
        const b = blocks.get(c.block);
        out.push({
          severity: 'info',
          code: 'cdc-hint',
          category: 'cdc',
          message: `${lv.entity}: '${n.name}' crosses clock domains: driven in ${name(from)}, read by '${b?.label ?? c.block}' in ${to
            .map(name)
            .join(' / ')}`,
          loc: n.loc ?? b?.loc,
          target: { path, block: c.block, port: c.port, net: n.id },
        });
      }
    }
  }
  return out;
}

export function problemCounts(list: Problem[]): Record<Severity, number> {
  const c: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const p of list) c[p.severity]++;
  return c;
}
