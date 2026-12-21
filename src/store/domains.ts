/**
 * Clock domains across the hierarchy. A clock net is followed up through the level's own ports to the
 * level where it is produced (a generator output, a top-level pin), so the same clock gets the same
 * colour on every level. Blocks take the colour of the clocks on their clock inputs, data nets the
 * colour of their driver's single domain.
 */
import type { ElaborationResult } from '../elaborate';
import { BOUNDARY } from '../elaborate';
import type { LevelView } from '../model/types';
import { blockClockNets } from '../layout/rules';
import { DOMAIN_COLORS } from '../settings/settings';
import { hierarchyIndex } from './navigation';

export interface ClockDomain {
  /** `${levelPath}::${netId}` where the clock originates */
  id: string;
  /** net name at the origin */
  name: string;
  level: string;
  color: string;
}

export interface LevelDomains {
  /** net id -> domain id (clock nets and single-domain data nets) */
  net: Map<string, string>;
  /** block id -> domain ids of its clocks */
  block: Map<string, string[]>;
  /** domains present on this level, in colour order */
  used: ClockDomain[];
}

export interface Domains {
  all: Map<string, ClockDomain>;
  level(path: string): LevelDomains;
}

const cache = new WeakMap<ElaborationResult, Domains>();

export function clockDomains(result: ElaborationResult): Domains {
  const hit = cache.get(result);
  if (hit) return hit;
  const ix = hierarchyIndex(result.hierarchy);
  const canon = new Map<string, string>();

  /** origin of net `net` of level `path` */
  const origin = (path: string, net: string, depth = 0): string => {
    const k = `${path}::${net}`;
    const c = canon.get(k);
    if (c) return c;
    let out = k;
    const lv = result.levels[path];
    const parent = ix.parent.get(path);
    // an input (or inout) port of the level drives the net from outside: follow it to the parent
    const pin = lv?.nets.find((n) => n.id === net)?.connections.find((x) => x.block === BOUNDARY && x.role !== 'load');
    if (pin && parent && depth < 64) {
      const plv = result.levels[parent];
      const inst = plv?.blocks.find((b) => b.childPath === path);
      const pn = inst?.ports.find((p) => p.name === pin.port)?.nets[0];
      if (pn) out = origin(parent, pn, depth + 1);
    }
    canon.set(k, out);
    return out;
  };

  // every clock net of every level, ordered top-down so colours follow the hierarchy
  const ids: string[] = [];
  const paths = Object.keys(result.levels).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  for (const path of paths)
    for (const n of result.levels[path].nets) {
      if (!n.isClock) continue;
      const o = origin(path, n.id);
      if (!ids.includes(o)) ids.push(o);
    }
  const all = new Map<string, ClockDomain>();
  ids.forEach((id, i) => {
    const [level, net] = id.split('::');
    const name = result.levels[level]?.nets.find((n) => n.id === net)?.name ?? net;
    all.set(id, { id, name, level, color: DOMAIN_COLORS[i % DOMAIN_COLORS.length] });
  });

  const levels = new Map<string, LevelDomains>();
  const d: Domains = {
    all,
    level(path) {
      let l = levels.get(path);
      if (!l) levels.set(path, (l = levelDomains(result.levels[path], path, origin, all)));
      return l;
    },
  };
  cache.set(result, d);
  return d;
}

function levelDomains(
  lv: LevelView | undefined,
  path: string,
  origin: (path: string, net: string) => string,
  all: Map<string, ClockDomain>,
): LevelDomains {
  const net = new Map<string, string>();
  const block = new Map<string, string[]>();
  if (!lv) return { net, block, used: [] };
  for (const n of lv.nets) if (n.isClock) net.set(n.id, origin(path, n.id));
  for (const b of lv.blocks) {
    const ds = [...new Set(blockClockNets(b).map((n) => net.get(n)).filter((x): x is string => !!x))];
    if (ds.length) block.set(b.id, ds);
  }
  // data nets: the single domain of their drivers (a border input takes the domain of the level's only clock)
  const levelClocks = [...new Set([...net.values()])];
  for (const n of lv.nets) {
    if (net.has(n.id)) continue;
    const doms = new Set<string>();
    let unknown = false;
    for (const c of n.connections) {
      if (c.role === 'load') continue;
      if (c.block === BOUNDARY) {
        if (levelClocks.length === 1) doms.add(levelClocks[0]);
        else unknown = true;
        continue;
      }
      const bd = block.get(c.block);
      if (bd?.length === 1) doms.add(bd[0]);
      else unknown = true;
    }
    if (doms.size === 1 && !unknown) net.set(n.id, [...doms][0]);
  }
  const used = [...all.values()].filter((dm) => [...net.values()].includes(dm.id) || [...block.values()].some((l) => l.includes(dm.id)));
  return { net, block, used };
}
