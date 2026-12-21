/**
 * Ctrl+F search over the whole design: instances, entities, nets and ports of every level.
 * The index is built once per elaboration; a query is a case-insensitive substring
 * (`*` matches anything), ranked exact > prefix > word start > anywhere.
 */
import type { ElaborationResult } from '../elaborate';
import { BOUNDARY } from '../elaborate';
import type { DiagnosticTarget } from '../model/types';
import { hierarchyIndex } from './navigation';

export type SearchKind = 'instance' | 'entity' | 'net' | 'port';

export interface SearchItem {
  kind: SearchKind;
  /** matched text */
  name: string;
  /** secondary text: entity of an instance, type of a net... */
  detail: string;
  /** level path shown to the user */
  where: string;
  target: DiagnosticTarget;
  /** lower-case search text */
  key: string;
  /** another text that also matches (`u_regs.s_axi_awaddr` for a block port) */
  alt?: string;
}

export interface SearchHit extends SearchItem {
  rank: number;
}

const KIND_ORDER: Record<SearchKind, number> = { instance: 0, entity: 1, net: 2, port: 3 };

const cache = new WeakMap<ElaborationResult, SearchItem[]>();

export function searchIndex(result: ElaborationResult): SearchItem[] {
  const hit = cache.get(result);
  if (hit) return hit;
  const items: SearchItem[] = [];
  const ix = hierarchyIndex(result.hierarchy);
  const paths = Object.keys(result.levels).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  // entities: open the level of their first instance (the top for the top entity)
  const firstLevel = new Map<string, { path: string; count: number }>();
  for (const path of paths) {
    const e = result.levels[path].entity.toLowerCase();
    const f = firstLevel.get(e);
    if (f) f.count++;
    else firstLevel.set(e, { path, count: 1 });
  }
  for (const path of paths) {
    const lv = result.levels[path];
    for (const b of lv.blocks) {
      if (b.kind !== 'instance') continue;
      items.push({ kind: 'instance', name: b.label, detail: b.entity, where: path, target: { path, block: b.id }, key: b.label.toLowerCase() });
    }
  }
  for (const [e, { path, count }] of firstLevel) {
    const name = result.levels[path].entity;
    const node = ix.nodes.get(path);
    const detail = count > 1 ? `${count} instances` : node && ix.parent.has(path) ? node.instLabel : 'top';
    items.push({ kind: 'entity', name, detail, where: path, target: { path }, key: e });
  }
  // black boxes have no level of their own: find them by component name at their instance
  const blackBoxes = new Set<string>();
  for (const path of paths)
    for (const b of result.levels[path].blocks) {
      const k = b.entity.toLowerCase();
      if (b.kind !== 'instance' || !b.isBlackBox || firstLevel.has(k) || blackBoxes.has(k)) continue;
      blackBoxes.add(k);
      items.push({ kind: 'entity', name: b.entity, detail: 'black box', where: path, target: { path, block: b.id }, key: k });
    }
  for (const path of paths) {
    const lv = result.levels[path];
    // the level's own ports are listed once, as ports (they lead to their net)
    for (const n of lv.nets) {
      if (n.kind === 'port') continue;
      items.push({
        kind: 'net',
        name: n.name,
        detail: `${n.kind}${n.widthLabel ? ' ' + n.widthLabel : ''}`,
        where: path,
        target: { path, net: n.id },
        key: n.name.toLowerCase(),
      });
    }
    for (const p of lv.ports)
      items.push({
        kind: 'port',
        name: p.name,
        detail: `${p.dir} · ${lv.entity}`,
        where: path,
        target: { path, block: BOUNDARY, port: p.name, net: p.nets[0] },
        key: p.name.toLowerCase(),
      });
    for (const b of lv.blocks) {
      if (b.kind !== 'instance') continue;
      for (const p of b.ports)
        items.push({
          kind: 'port',
          name: `${b.label}.${p.name}`,
          detail: `${p.dir}${p.widthLabel ? ' ' + p.widthLabel : ''}`,
          where: path,
          target: { path, block: b.id, port: p.name, net: p.nets[0] },
          key: p.name.toLowerCase(),
          alt: `${b.label}.${p.name}`.toLowerCase(),
        });
    }
  }
  cache.set(result, items);
  return items;
}

export interface SearchOptions {
  kinds?: SearchKind[];
  /** only this level */
  path?: string;
  limit?: number;
}

/** matches of `query`, best first; `total` counts all matches before the limit */
export function search(items: SearchItem[], query: string, opts: SearchOptions = {}): { hits: SearchHit[]; total: number } {
  const q = query.trim().toLowerCase();
  if (!q) return { hits: [], total: 0 };
  const re = q.includes('*') ? new RegExp(q.split('*').map(escapeRe).join('.*')) : undefined;
  const kinds = opts.kinds?.length ? new Set(opts.kinds) : undefined;
  const hits: SearchHit[] = [];
  for (const it of items) {
    if (kinds && !kinds.has(it.kind)) continue;
    if (opts.path && it.where !== opts.path) continue;
    const rank = re ? reRank(re, it.key, it.alt) : best(rankOf(it.key, q), it.alt === undefined ? -1 : rankOf(it.alt, q));
    if (rank < 0) continue;
    hits.push({ ...it, rank });
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.where.split('/').length - b.where.split('/').length ||
      a.key.length - b.key.length ||
      a.name.localeCompare(b.name) ||
      a.where.localeCompare(b.where),
  );
  return { hits: hits.slice(0, opts.limit ?? 200), total: hits.length };
}

const best = (a: number, b: number) => (a < 0 ? b : b < 0 ? a : Math.min(a, b));

function reRank(re: RegExp, key: string, alt?: string): number {
  const whole = new RegExp(`^(?:${re.source})$`);
  if (whole.test(key) || (alt !== undefined && whole.test(alt))) return 0;
  return re.test(key) || (alt !== undefined && re.test(alt)) ? 3 : -1;
}

function rankOf(key: string, q: string): number {
  if (key === q) return 0;
  if (key.startsWith(q)) return 1;
  const i = key.indexOf(q);
  if (i < 0) return -1;
  return /[_.\d]/.test(key[i - 1]) ? 2 : 3;
}

const escapeRe = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
