/** Turn browser File objects (or embedded sources) into an elaborated project. */
import { Elaborator, type ElaborationResult } from '../elaborate';
import { isHdlFile, parseSources, type SourceFile } from '../frontends';
import { decodeSource } from '../io/decode';

export interface Project {
  name: string;
  files: SourceFile[];
  elab: Elaborator;
  result: ElaborationResult;
  /** increments on every load; used to key layout caches */
  id: number;
}

let nextId = 1;

export async function readFiles(list: Iterable<File>): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const f of list) {
    const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    if (!isHdlFile(path)) continue;
    out.push({ path, text: decodeSource(new Uint8Array(await f.arrayBuffer())) });
  }
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

export function buildProject(name: string, files: SourceFile[], top?: string): Project {
  const elab = new Elaborator(parseSources(files));
  const result = elab.run(top);
  return { name, files, elab, result, id: nextId++ };
}

/** re-elaborate with another top entity (same parse results) */
export function withTop(p: Project, top: string): Project {
  return { ...p, result: p.elab.run(top), id: nextId++ };
}

export function exampleFiles(): SourceFile[] {
  const mods = import.meta.glob('/examples/**/*.{vhd,vhdl}', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >;
  return Object.entries(mods)
    .map(([path, text]) => ({ path: path.replace(/^\/examples\//, ''), text }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
