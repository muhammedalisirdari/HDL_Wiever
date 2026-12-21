/**
 * Pure hierarchy-navigation helpers (no React, no store): parent/child lookup, breadcrumb,
 * and mapping a net across a hierarchy boundary ("follow into" / "follow up").
 */
import { BOUNDARY, type ElaborationResult } from '../elaborate';
import type { HierarchyNode, LevelView } from '../model/types';

export interface HierarchyIndex {
  nodes: Map<string, HierarchyNode>;
  parent: Map<string, string>;
}

const indexCache = new WeakMap<HierarchyNode, HierarchyIndex>();

export function hierarchyIndex(root?: HierarchyNode): HierarchyIndex {
  if (!root) return { nodes: new Map(), parent: new Map() };
  let ix = indexCache.get(root);
  if (ix) return ix;
  ix = { nodes: new Map(), parent: new Map() };
  const stack: HierarchyNode[] = [root];
  while (stack.length) {
    const n = stack.pop()!;
    ix.nodes.set(n.path, n);
    for (const c of n.children) {
      ix.parent.set(c.path, n.path);
      stack.push(c);
    }
  }
  indexCache.set(root, ix);
  return ix;
}

export interface Crumb {
  path: string;
  /** path segment(s) below the parent, e.g. `u_stream` or `g_taps/u_tap` */
  label: string;
  entity: string;
}

export function breadcrumb(ix: HierarchyIndex, path: string): Crumb[] {
  const out: Crumb[] = [];
  for (let p: string | undefined = path; p !== undefined; p = ix.parent.get(p)) {
    const n = ix.nodes.get(p);
    if (!n) break;
    const parent = ix.parent.get(p);
    out.push({ path: p, label: parent ? p.slice(parent.length + 1) : n.entity, entity: n.entity });
  }
  return out.reverse();
}

export interface FocusTarget {
  block?: string;
  port?: string;
  net?: string;
}

export interface NetTarget {
  path: string;
  nets: string[];
  /** what to bring into view: a block (or BOUNDARY) port, a block, or a net */
  focus: FocusTarget;
}

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** the nets attached to the level's own port `port` */
export function boundaryNets(level: LevelView, port: string): string[] {
  return level.nets.filter((n) => n.connections.some((c) => c.block === BOUNDARY && eq(c.port, port))).map((n) => n.id);
}

/** block port `port` of instance `blockId` in `path` -> the matching boundary net inside the instance */
export function followInto(result: ElaborationResult, path: string, blockId: string, port: string): NetTarget | undefined {
  const block = result.levels[path]?.blocks.find((b) => b.id === blockId);
  if (!block?.childPath) return undefined;
  const child = result.levels[block.childPath];
  if (!child) return undefined;
  const pin = child.ports.find((p) => eq(p.name, port));
  if (!pin) return undefined;
  return { path: child.path, nets: boundaryNets(child, pin.name), focus: { block: BOUNDARY, port: pin.name } };
}

/** the level's own port `port` -> the nets on the same port of its instance in the parent level */
export function followUp(result: ElaborationResult, path: string, port: string): NetTarget | undefined {
  const ix = hierarchyIndex(result.hierarchy);
  const parentPath = ix.parent.get(path);
  const parent = parentPath ? result.levels[parentPath] : undefined;
  if (!parent) return undefined;
  const block = parent.blocks.find((b) => b.childPath === path);
  const bp = block?.ports.find((p) => eq(p.name, port));
  if (!block || !bp) return undefined;
  return { path: parent.path, nets: bp.nets, focus: { block: block.id, port: bp.name } };
}
