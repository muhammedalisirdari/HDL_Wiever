import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseVhdl } from '../src/parsers/vhdl';
import { parseSources, type SourceFile } from '../src/frontends';
import type { ArchitectureUnit, EntityUnit, ParseResult } from '../src/model/types';

export const EXAMPLES = join(__dirname, '..', 'examples');

export function loadDir(dir: string): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.vhdl?$/i.test(f)) out.push({ path: relative(dir, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

export function parseExamples(): ParseResult[] {
  return parseSources(loadDir(EXAMPLES));
}

export function parse(src: string, file = 'test.vhd'): ParseResult {
  return parseVhdl(src, file);
}

export function entity(r: ParseResult, name?: string): EntityUnit {
  const e = r.units.find((u): u is EntityUnit => u.unit === 'entity' && (!name || u.name.toLowerCase() === name));
  if (!e) throw new Error('entity not found');
  return e;
}

export function arch(r: ParseResult): ArchitectureUnit {
  const a = r.units.find((u): u is ArchitectureUnit => u.unit === 'architecture');
  if (!a) throw new Error('architecture not found');
  return a;
}
