/**
 * Syntax highlighting for the source panel, from the same lexer the parser uses. The text between
 * tokens holds only white space and comments, so comments are recovered from those gaps.
 */
import { lex, RESERVED } from './lexer';

export type HlClass = 'kw' | 'type' | 'num' | 'str' | 'com' | 'attr' | 'op' | 'id' | 'ws';

export interface HlSpan {
  cls: HlClass;
  text: string;
}

const TYPES = new Set(
  (
    'std_logic std_logic_vector std_ulogic std_ulogic_vector unsigned signed integer natural positive boolean ' +
    'bit bit_vector string character real time line text sfixed ufixed float'
  ).split(' '),
);

/** the source as lines of classified spans (line i = source line i + 1) */
export function highlightVhdl(src: string): HlSpan[][] {
  const flat: { cls: HlClass; start: number; end: number }[] = [];
  const { tokens } = lex(src);
  let pos = 0;
  let prev: (typeof tokens)[number] | undefined;
  const gap = (end: number) => {
    let i = pos;
    while (i < end) {
      if (src.startsWith('--', i)) {
        let j = src.indexOf('\n', i);
        if (j < 0 || j > end) j = end;
        flat.push({ cls: 'com', start: i, end: j });
        i = j;
      } else if (src.startsWith('/*', i)) {
        let j = src.indexOf('*/', i + 2);
        j = j < 0 || j + 2 > end ? end : j + 2;
        flat.push({ cls: 'com', start: i, end: j });
        i = j;
      } else {
        let j = i + 1;
        while (j < end && !src.startsWith('--', j) && !src.startsWith('/*', j)) j++;
        flat.push({ cls: 'ws', start: i, end: j });
        i = j;
      }
    }
  };
  for (const tk of tokens) {
    if (tk.kind === 'eof') break;
    if (tk.start > pos) gap(tk.start);
    let cls: HlClass;
    switch (tk.kind) {
      case 'ident':
        cls = RESERVED.has(tk.lower) ? 'kw' : TYPES.has(tk.lower) ? 'type' : prev?.text === "'" && prev.kind === 'op' ? 'attr' : 'id';
        break;
      case 'number':
        cls = 'num';
        break;
      case 'char':
      case 'string':
      case 'bitstring':
        cls = 'str';
        break;
      default:
        cls = 'op';
    }
    flat.push({ cls, start: tk.start, end: tk.end });
    pos = tk.end;
    prev = tk;
  }
  if (pos < src.length) gap(src.length);

  // split into lines (comments and white space can span several)
  const lines: HlSpan[][] = [[]];
  for (const s of flat) {
    const parts = src.slice(s.start, s.end).split('\n');
    parts.forEach((text, i) => {
      if (i > 0) lines.push([]);
      const t = text.replace(/\r$/, '');
      if (t) lines[lines.length - 1].push({ cls: s.cls, text: t });
    });
  }
  return lines;
}
