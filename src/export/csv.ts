/** CSV exports of an elaborated design: hierarchy, instances and nets of every level. */
import type { ElaborationResult } from '../elaborate';
import { BOUNDARY } from '../elaborate';
import type { GenericValue, HierarchyNode, LevelView, SourceLoc } from '../model/types';

export type CsvKind = 'hierarchy' | 'instances' | 'nets';

/** RFC 4180 field: quoted when it holds a comma, quote or line break */
export function csvField(v: string | number | boolean | undefined): string {
  const s = v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number | boolean | undefined)[][]): string {
  return rows.map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** `NAME=expr` with the evaluated value when the expression is not already it */
const generics = (g: GenericValue[]) =>
  g
    .map((x) => {
      const v = x.value === undefined ? undefined : String(x.value);
      const shown = v !== undefined && v.toLowerCase() !== x.text.toLowerCase() ? `${x.text} (=${v})` : x.text;
      return `${x.name}=${shown}${x.isDefault ? ' (default)' : ''}`;
    })
    .join('; ');
const file = (l?: SourceLoc) => l?.file;
const line = (l?: SourceLoc) => l?.line;
const yes = (b: boolean | undefined) => (b ? 'yes' : '');

const levelsInOrder = (r: ElaborationResult): LevelView[] => {
  const out: LevelView[] = [];
  const walk = (n: HierarchyNode) => {
    const lv = r.levels[n.path];
    if (lv) out.push(lv);
    n.children.forEach(walk);
  };
  if (r.hierarchy) walk(r.hierarchy);
  return out;
};

export function hierarchyCsv(r: ElaborationResult): string {
  const rows: (string | number | boolean | undefined)[][] = [
    ['path', 'depth', 'instance', 'entity', 'architecture', 'black_box', 'inactive', 'replication', 'generics', 'file', 'line'],
  ];
  const walk = (n: HierarchyNode, depth: number) => {
    rows.push([
      n.path,
      depth,
      depth ? n.instLabel : '',
      n.entity,
      n.arch,
      yes(n.isBlackBox),
      yes(n.inactive),
      n.replication,
      generics(n.generics),
      file(n.loc),
      line(n.loc),
    ]);
    n.children.forEach((c) => walk(c, depth + 1));
  };
  if (r.hierarchy) walk(r.hierarchy, 0);
  return toCsv(rows);
}

export function instancesCsv(r: ElaborationResult): string {
  const rows: (string | number | boolean | undefined)[][] = [
    ['level', 'instance', 'kind', 'entity', 'architecture', 'black_box', 'generate', 'generics', 'ports', 'file', 'line'],
  ];
  for (const lv of levelsInOrder(r)) {
    const frames = new Map(lv.frames.map((f) => [f.id, f]));
    for (const b of lv.blocks)
      rows.push([
        lv.path,
        b.kind === 'instance' ? b.label : b.label || b.id,
        b.kind === 'instance' ? 'instance' : b.entity,
        b.kind === 'instance' ? b.entity : '',
        b.arch,
        yes(b.isBlackBox),
        b.frameId ? frames.get(b.frameId)?.label ?? b.frameId : '',
        generics(b.generics),
        b.ports.length,
        file(b.loc),
        line(b.loc),
      ]);
  }
  return toCsv(rows);
}

export function netsCsv(r: ElaborationResult): string {
  const rows: (string | number | boolean | undefined)[][] = [
    ['level', 'net', 'kind', 'type', 'width', 'clock', 'reset', 'drivers', 'loads', 'bidirectional', 'file', 'line'],
  ];
  for (const lv of levelsInOrder(r)) {
    const label = new Map(lv.blocks.map((b) => [b.id, b.label || b.id]));
    for (const n of lv.nets) {
      const ends = (role: string) =>
        n.connections
          .filter((c) => c.role === role)
          .map((c) => (c.block === BOUNDARY ? `port ${c.port}` : `${label.get(c.block) ?? c.block}.${c.port}`))
          .join('; ');
      rows.push([
        lv.path,
        n.name,
        n.kind,
        n.type,
        n.widthLabel ?? n.width,
        yes(n.isClock),
        yes(n.isReset),
        ends('driver'),
        ends('load'),
        ends('bidir'),
        file(n.loc),
        line(n.loc),
      ]);
    }
  }
  return toCsv(rows);
}

export function designCsv(r: ElaborationResult, kind: CsvKind): string {
  return kind === 'hierarchy' ? hierarchyCsv(r) : kind === 'instances' ? instancesCsv(r) : netsCsv(r);
}
