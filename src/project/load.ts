/** Turn browser File objects (or embedded sources) into an elaborated project. */
import { Elaborator, type ElaborationResult } from '../elaborate';
import { isHdlFile, parseSources, type SourceFile } from '../frontends';
import { decodeSource } from '../io/decode';
import type { ElaborationOptions, ParseResult } from '../model/types';
import { FILE_SUFFIX } from '../settings/settings';

export interface Project {
  name: string;
  files: SourceFile[];
  parsed: ParseResult[];
  /** clock / reset patterns the design was elaborated with */
  options: ElaborationOptions;
  elab: Elaborator;
  result: ElaborationResult;
  /** increments on every load; used to key layout caches */
  id: number;
}

let nextId = 1;

/** a file with the path it had inside the picked / dropped folder */
export interface PickedFile {
  file: File;
  path: string;
}

export const isProjectFile = (path: string) => path.toLowerCase().endsWith(FILE_SUFFIX);

/** VHDL sources of the selection, plus any `.vhdviz.json` project files found next to them */
export async function readFiles(list: Iterable<PickedFile>): Promise<SourceFile[]> {
  return (await readSelection(list)).sources;
}

export async function readSelection(list: Iterable<PickedFile>): Promise<{ sources: SourceFile[]; projectFiles: SourceFile[] }> {
  const sources: SourceFile[] = [];
  const projectFiles: SourceFile[] = [];
  for (const { file, path } of list) {
    if (isHdlFile(path)) sources.push({ path, text: decodeSource(new Uint8Array(await file.arrayBuffer())) });
    else if (isProjectFile(path)) projectFiles.push({ path, text: await file.text() });
  }
  sources.sort((a, b) => a.path.localeCompare(b.path));
  projectFiles.sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
  return { sources, projectFiles };
}

/** files and folders (recursively) from a drop event; uses the File System entries API where available */
export async function droppedFiles(dt: DataTransfer): Promise<PickedFile[]> {
  const entries = Array.from(dt.items ?? [])
    .map((it) => (it.kind === 'file' ? it.webkitGetAsEntry?.() : null))
    .filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return Array.from(dt.files, (file) => ({ file, path: file.name }));
  const out: PickedFile[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ file, path: prefix + entry.name });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries returns the listing in batches until it returns an empty one
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

export function buildProject(name: string, files: SourceFile[], top?: string, options: ElaborationOptions = {}): Project {
  const parsed = parseSources(files);
  const elab = new Elaborator(parsed, options);
  const result = elab.run(top);
  return { name, files, parsed, options, elab, result, id: nextId++ };
}

/** re-elaborate with other clock / reset patterns (same parse results, same top) */
export function withOptions(p: Project, options: ElaborationOptions): Project {
  const elab = new Elaborator(p.parsed, options);
  return { ...p, options, elab, result: elab.run(p.result.hierarchy?.entity), id: nextId++ };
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
