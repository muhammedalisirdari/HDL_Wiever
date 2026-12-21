/**
 * Error-tolerant VHDL lexer (VHDL-93/2002/2008).
 * Never throws: unknown characters become `op` tokens of length 1 and lexing goes on.
 * Comments are not part of the token stream; they are collected separately so the
 * parser can attach end-of-line comments to declarations.
 */

export type TokenKind = 'ident' | 'number' | 'char' | 'string' | 'bitstring' | 'op' | 'eof';

export interface Token {
  kind: TokenKind;
  /** original text */
  text: string;
  /** lower-cased text for identifiers (extended identifiers keep their case) */
  lower: string;
  line: number;
  col: number;
  start: number;
  end: number;
}

export interface Comment {
  text: string;
  line: number;
  /** line where the comment ends (block comments) */
  endLine: number;
  /** true when code tokens precede the comment on its line */
  trailing: boolean;
}

export interface LexResult {
  tokens: Token[];
  comments: Comment[];
}

export const RESERVED = new Set(
  (
    'abs access after alias all and architecture array assert assume assume_guarantee attribute begin block body ' +
    'buffer bus case component configuration constant context cover default disconnect downto else elsif end ' +
    'entity exit fairness file for force function generate generic group guarded if impure in inertial inout ' +
    'is label library linkage literal loop map mod nand new next nor not null of on open or others out package ' +
    'parameter port postponed procedure process property protected pure range record register reject release ' +
    'rem report restrict restrict_guarantee return rol ror select sequence severity shared signal sla sll sra ' +
    'srl strong subtype then to transport type unaffected units until use variable vmode vprop vunit wait when ' +
    'while with xnor xor'
  ).split(' '),
);

const TWO_CHAR_OPS = new Set(['=>', '<=', ':=', '/=', '>=', '**', '<>', '??', '?=', '?<', '?>', '<<', '>>']);

const BITSTRING_PREFIX = /^(?:[us]?[box]|d)$/i;

function isIdentStart(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c.charCodeAt(0) > 127;
}
function isIdentPart(c: string): boolean {
  return isIdentStart(c) || (c >= '0' && c <= '9') || c === '_';
}
function isDigit(c: string): boolean {
  return c >= '0' && c <= '9';
}

export function lex(src: string): LexResult {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  let lineHasCode = false;
  const n = src.length;

  const push = (kind: TokenKind, start: number, end: number, lower?: string) => {
    const text = src.slice(start, end);
    tokens.push({ kind, text, lower: lower ?? text.toLowerCase(), line, col: start - lineStart + 1, start, end });
    lineHasCode = true;
  };

  while (i < n) {
    const c = src[i];
    // newlines
    if (c === '\n') {
      i++;
      line++;
      lineStart = i;
      lineHasCode = false;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === '\u00a0') {
      i++;
      continue;
    }
    // line comment
    if (c === '-' && src[i + 1] === '-') {
      let j = i + 2;
      while (j < n && src[j] !== '\n') j++;
      comments.push({ text: src.slice(i + 2, j).trim(), line, endLine: line, trailing: lineHasCode });
      i = j;
      continue;
    }
    // block comment (2008)
    if (c === '/' && src[i + 1] === '*') {
      const startLine = line;
      const trailing = lineHasCode;
      let j = i + 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) {
        if (src[j] === '\n') {
          line++;
          lineStart = j + 1;
        }
        j++;
      }
      comments.push({ text: src.slice(i + 2, j).trim(), line: startLine, endLine: line, trailing });
      i = Math.min(n, j + 2);
      if (line !== startLine) lineHasCode = false;
      continue;
    }
    // identifiers / keywords / bit strings with base prefix
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentPart(src[j])) j++;
      const word = src.slice(i, j);
      if (src[j] === '"' && BITSTRING_PREFIX.test(word)) {
        j = scanString(src, j + 1, '"');
        push('bitstring', i, j);
      } else {
        push('ident', i, j);
      }
      i = j;
      continue;
    }
    // extended identifier \foo bar\
    if (c === '\\') {
      let j = i + 1;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') {
          if (src[j + 1] === '\\') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      const text = src.slice(i, j);
      push('ident', i, j, text);
      i = j;
      continue;
    }
    // numbers (decimal, based, with optional bit-string length prefix like 8x"FF")
    if (isDigit(c)) {
      let j = i;
      while (j < n && (isDigit(src[j]) || src[j] === '_')) j++;
      if (src[j] === '#' || src[j] === ':') {
        // based literal 16#FF# (':' is the VHDL-87 replacement char)
        const delim = src[j];
        let k = j + 1;
        while (k < n && /[0-9a-fA-F_.]/.test(src[k])) k++;
        if (src[k] === delim) {
          j = k + 1;
          j = scanExponent(src, j);
          push('number', i, j);
          i = j;
          continue;
        }
      }
      // bit string literal with length: 8x"FF", 12UB"..."
      let k = j;
      while (k < n && /[a-zA-Z]/.test(src[k])) k++;
      if (k > j && src[k] === '"' && BITSTRING_PREFIX.test(src.slice(j, k))) {
        k = scanString(src, k + 1, '"');
        push('bitstring', i, k);
        i = k;
        continue;
      }
      if (src[j] === '.' && isDigit(src[j + 1] ?? '')) {
        j++;
        while (j < n && (isDigit(src[j]) || src[j] === '_')) j++;
      }
      j = scanExponent(src, j);
      push('number', i, j);
      i = j;
      continue;
    }
    // string literal
    if (c === '"') {
      const j = scanString(src, i + 1, '"');
      push('string', i, j);
      i = j;
      continue;
    }
    // character literal vs attribute tick
    if (c === "'") {
      const prev = tokens[tokens.length - 1];
      const prevIsName =
        prev &&
        ((prev.kind === 'ident' && (!RESERVED.has(prev.lower) || prev.lower === 'all')) ||
          prev.text === ')' ||
          prev.text === ']');
      if (!prevIsName && i + 2 < n && src[i + 2] === "'") {
        push('char', i, i + 3);
        i += 3;
        continue;
      }
      push('op', i, i + 1);
      i++;
      continue;
    }
    // operators / punctuation
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      // `?/=`, `?<=`, `?>=` (2008 matching ops)
      if (c === '?' && (src.slice(i, i + 3) === '?/=' || src.slice(i, i + 3) === '?<=' || src.slice(i, i + 3) === '?>=')) {
        push('op', i, i + 3);
        i += 3;
        continue;
      }
      push('op', i, i + 2);
      i += 2;
      continue;
    }
    push('op', i, i + 1);
    i++;
  }
  tokens.push({ kind: 'eof', text: '', lower: '', line, col: i - lineStart + 1, start: n, end: n });
  return { tokens, comments };
}

function scanString(src: string, j: number, q: string): number {
  const n = src.length;
  while (j < n && src[j] !== '\n') {
    if (src[j] === q) {
      if (src[j + 1] === q) {
        j += 2;
        continue;
      }
      return j + 1;
    }
    j++;
  }
  return j; // unterminated: stop at end of line
}

function scanExponent(src: string, j: number): number {
  if (src[j] === 'e' || src[j] === 'E') {
    let k = j + 1;
    if (src[k] === '+' || src[k] === '-') k++;
    if (isDigit(src[k] ?? '')) {
      while (k < src.length && (isDigit(src[k]) || src[k] === '_')) k++;
      return k;
    }
  }
  return j;
}
