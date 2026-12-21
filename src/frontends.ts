/**
 * Language frontends. Each frontend turns one source file into the language-independent
 * ParseResult. Adding Verilog/SystemVerilog = adding an entry here.
 */
import type { ParseResult } from './model/types';
import { parseVhdl, VHDL_EXTENSIONS } from './parsers/vhdl';

export interface SourceFile {
  /** path relative to the loaded project root, `/` separated */
  path: string;
  text: string;
}

export interface Frontend {
  language: ParseResult['language'];
  extensions: string[];
  parse(text: string, path: string): ParseResult;
}

export const FRONTENDS: Frontend[] = [{ language: 'vhdl', extensions: VHDL_EXTENSIONS, parse: parseVhdl }];

export function frontendFor(path: string): Frontend | undefined {
  const lower = path.toLowerCase();
  return FRONTENDS.find((f) => f.extensions.some((e) => lower.endsWith(e)));
}

export function isHdlFile(path: string): boolean {
  return frontendFor(path) !== undefined;
}

/** Parse every supported file; unsupported files are ignored. Never throws for bad input. */
export function parseSources(files: SourceFile[]): ParseResult[] {
  const out: ParseResult[] = [];
  for (const f of files) {
    const fe = frontendFor(f.path);
    if (!fe) continue;
    try {
      out.push(fe.parse(f.text, f.path));
    } catch (e) {
      out.push({
        file: f.path,
        language: fe.language,
        units: [],
        diagnostics: [
          { severity: 'error', code: 'parse-error', message: `internal parser error: ${(e as Error).message}`, loc: { file: f.path, line: 1, col: 1 } },
        ],
      });
    }
  }
  return out;
}
