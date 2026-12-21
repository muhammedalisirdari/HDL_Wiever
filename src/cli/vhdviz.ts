/**
 * vhdviz CLI: parse + elaborate a VHDL project and write the intermediate model as JSON.
 *   vhdviz <file|dir>... [-o out.json] [--csv PREFIX] [--top NAME] [--list-tops] [--no-levels] [--compact] [--quiet]
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { parseSources, isHdlFile, type SourceFile } from '../frontends';
import { decodeSource } from '../io/decode';
import { Elaborator } from '../elaborate';
import type { Diagnostic } from '../model/types';
import { designCsv, type CsvKind } from '../export/csv';

const VERSION = '0.1.0';

const USAGE = `vhdviz ${VERSION} - VHDL structural viewer, model export

Usage: vhdviz <file|dir>... [options]

Options:
  -o, --out FILE   write JSON to FILE (default: stdout)
  --csv PREFIX     write PREFIX-hierarchy.csv, PREFIX-instances.csv and PREFIX-nets.csv
                   (no JSON on stdout unless -o is given too)
  --top NAME       top-level entity (default: auto-detected)
  --list-tops      print top-level candidates and exit
  --no-levels      omit per-level views (index + hierarchy only)
  --compact        no indentation in the JSON output
  -q, --quiet      do not print diagnostics to stderr
  -h, --help       show this help
`;

interface Args {
  inputs: string[];
  out?: string;
  csv?: string;
  top?: string;
  listTops: boolean;
  levels: boolean;
  compact: boolean;
  quiet: boolean;
}

function parseArgs(argv: string[]): Args | string {
  const a: Args = { inputs: [], listTops: false, levels: true, compact: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    switch (x) {
      case '-o':
      case '--out':
        a.out = argv[++i];
        if (!a.out) return 'missing value for --out';
        break;
      case '--csv':
        a.csv = argv[++i];
        if (!a.csv) return 'missing value for --csv';
        break;
      case '--top':
        a.top = argv[++i];
        if (!a.top) return 'missing value for --top';
        break;
      case '--list-tops':
        a.listTops = true;
        break;
      case '--no-levels':
        a.levels = false;
        break;
      case '--compact':
        a.compact = true;
        break;
      case '-q':
      case '--quiet':
        a.quiet = true;
        break;
      case '-h':
      case '--help':
        return '';
      default:
        if (x.startsWith('-')) return `unknown option ${x}`;
        a.inputs.push(x);
    }
  }
  if (!a.inputs.length) return 'no input files or directories';
  return a;
}

function collect(inputs: string[]): SourceFile[] {
  const files: SourceFile[] = [];
  const root = inputs.length === 1 && statSync(inputs[0]).isDirectory() ? resolve(inputs[0]) : process.cwd();
  const add = (p: string) => {
    files.push({ path: relative(root, p).split(sep).join('/') || p, text: decodeSource(readFileSync(p)) });
  };
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (isHdlFile(name)) add(p);
    }
  };
  for (const inp of inputs) {
    const p = resolve(inp);
    if (statSync(p).isDirectory()) walk(p);
    else add(p);
  }
  return files;
}

function fmtDiag(d: Diagnostic): string {
  const where = d.loc ? `${d.loc.file}:${d.loc.line}:${d.loc.col}: ` : '';
  return `${where}${d.severity}: ${d.message} [${d.code}]`;
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === 'string') {
    if (args) process.stderr.write(`error: ${args}\n\n`);
    process.stderr.write(USAGE);
    return args ? 1 : 0;
  }
  let files: SourceFile[];
  try {
    files = collect(args.inputs);
  } catch (e) {
    process.stderr.write(`error: ${(e as Error).message}\n`);
    return 1;
  }
  if (!files.length) {
    process.stderr.write('error: no VHDL files found (.vhd, .vhdl)\n');
    return 2;
  }
  const t0 = Date.now();
  const elab = new Elaborator(parseSources(files), { top: args.top });
  if (args.listTops) {
    for (const t of elab.topCandidates()) process.stdout.write(`${elab.lib.entities.get(t)?.unit.name ?? t}\n`);
    return 0;
  }
  const result = elab.run(args.top);
  const output = {
    tool: 'vhdviz',
    version: VERSION,
    design: result.design,
    hierarchy: result.hierarchy ?? null,
    levels: args.levels ? result.levels : undefined,
  };
  const json = JSON.stringify(output, null, args.compact ? undefined : 2);
  if (args.out) writeFileSync(args.out, json + '\n');
  else if (!args.csv) process.stdout.write(json + '\n');
  if (args.csv) {
    for (const kind of ['hierarchy', 'instances', 'nets'] as CsvKind[]) {
      const file = `${args.csv}-${kind}.csv`;
      writeFileSync(file, '\ufeff' + designCsv(result, kind));
      if (!args.quiet) process.stderr.write(`wrote ${file}\n`);
    }
  }

  if (!args.quiet) {
    const diags = result.design.diagnostics;
    for (const d of diags) process.stderr.write(fmtDiag(d) + '\n');
    const count = (s: string) => diags.filter((d) => d.severity === s).length;
    const levels = Object.keys(result.levels).length;
    process.stderr.write(
      `\n${files.length} files, ${Object.keys(result.design.entities).length} entities, top: ${result.hierarchy?.entity ?? '-'}, ` +
        `${levels} levels; ${count('error')} errors, ${count('warning')} warnings, ${count('info')} infos (${Date.now() - t0} ms)\n`,
    );
  }
  return 0;
}

process.exitCode = main();
