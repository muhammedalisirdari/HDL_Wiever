/** Token-level helpers for VHDL expressions: text reconstruction, name extraction, actual classification. */
import type { ActualExpr, ActualKind } from '../../model/types';
import { RESERVED, type Token } from './lexer';


/** Type conversion / numeric_std functions that are never signals. */
export const CONVERSION_FUNCTIONS = new Set([
  'std_logic_vector', 'std_ulogic_vector', 'unsigned', 'signed', 'to_unsigned', 'to_signed', 'to_integer',
  'resize', 'to_stdlogicvector', 'to_stdulogicvector', 'to_bitvector', 'to_bit', 'to_x01', 'to_x01z', 'to_ux01',
  'to_01', 'conv_std_logic_vector', 'conv_integer', 'conv_unsigned', 'conv_signed', 'std_logic', 'std_ulogic',
  'integer', 'natural', 'positive', 'bit_vector', 'bit', 'boolean', 'real', 'to_slv', 'to_sl', 'to_sfixed',
  'to_ufixed', 'to_real', 'shift_left', 'shift_right', 'rotate_left', 'rotate_right', 'to_hstring', 'to_string',
  'rising_edge', 'falling_edge', 'now', 'true', 'false',
]);

const NO_SPACE_BEFORE = new Set([',', ')', ';', "'", '.']);
const NO_SPACE_AFTER = new Set(['(', "'", '.']);

/**
 * Rebuild normalized source text from tokens (drops comments, keeps the author's spacing:
 * tokens adjacent in the source stay adjacent, any gap becomes a single space).
 */
export function joinTokens(toks: Token[]): string {
  let out = '';
  let prev: Token | undefined;
  for (const t of toks) {
    if (prev) {
      let space: boolean;
      if (t.line === prev.line && t.start >= prev.end) space = t.start > prev.end;
      else if (t.kind === 'op' && NO_SPACE_BEFORE.has(t.text)) space = false;
      else if (prev.kind === 'op' && NO_SPACE_AFTER.has(prev.text)) space = false;
      else space = true;
      if (space) out += ' ';
    }
    out += t.text;
    prev = t;
  }
  return out;
}

/**
 * Candidate object names referenced in an expression, lower-case, in order of appearance.
 * Skips reserved words, attribute names (after `'`), record fields / selected suffixes (after `.`),
 * choice names before `=>` inside aggregates and known conversion functions.
 */
export function collectNames(toks: Token[]): string[] {
  const out: string[] = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind !== 'ident' || RESERVED.has(t.lower)) continue;
    const prev = toks[k - 1];
    if (prev && prev.kind === 'op' && (prev.text === "'" || prev.text === '.')) continue;
    const next = toks[k + 1];
    if (next && next.kind === 'op' && next.text === '=>') continue; // named aggregate choice
    if (CONVERSION_FUNCTIONS.has(t.lower) && next?.text === '(') continue;
    if (CONVERSION_FUNCTIONS.has(t.lower) && (t.lower === 'true' || t.lower === 'false')) continue;
    if (!out.includes(t.lower)) out.push(t.lower);
  }
  return out;
}

/** Classify a port-map / generic-map actual expression. */
export function classifyActual(toks: Token[]): ActualExpr {
  const text = joinTokens(toks);
  if (toks.length === 1 && toks[0].kind === 'ident' && toks[0].lower === 'open') {
    return { text: 'open', kind: 'open', names: [] };
  }
  const names = collectNames(toks);
  let kind: ActualKind;
  if (!names.length) kind = 'constant';
  else if (toks.length === 1) kind = 'signal';
  else if (isSimpleName(toks, 0) === toks.length) kind = 'field';
  else {
    const baseEnd = isSimpleName(toks, 0);
    kind = baseEnd > 0 ? suffixKind(toks, baseEnd) : 'expr';
  }
  return { text, kind, names };
}

/**
 * Kind of `name` followed by a chain of `(...)` / `.field` suffixes covering the whole expression:
 * conversion (`f(x)` with a known function), slice, index, field; `expr` otherwise.
 */
function suffixKind(toks: Token[], k: number): ActualKind {
  let last: ActualKind = 'signal';
  let groups = 0;
  let hasField = isSimpleName(toks, 0) > 1;
  while (k < toks.length) {
    if (toks[k].text === '(') {
      const close = matchParen(toks, k);
      if (close < 0) return 'expr';
      groups++;
      last = hasDepth0(toks.slice(k + 1, close), ['downto', 'to']) ? 'slice' : 'index';
      k = close + 1;
    } else if (toks[k].text === '.' && toks[k + 1]?.kind === 'ident') {
      hasField = true;
      last = 'field';
      k += 2;
    } else return 'expr';
  }
  const first = toks[0];
  if (groups === 1 && last !== 'field' && first.kind === 'ident' && CONVERSION_FUNCTIONS.has(first.lower)) return 'conversion';
  if (hasField) return 'field';
  return last;
}

/** length of a selected name `a.b.c` starting at k (0 if not a name) */
function isSimpleName(toks: Token[], k: number): number {
  if (toks[k]?.kind !== 'ident' || RESERVED.has(toks[k].lower)) return 0;
  let j = k + 1;
  while (toks[j]?.text === '.' && toks[j + 1]?.kind === 'ident') j += 2;
  return j;
}

function matchParen(toks: Token[], open: number): number {
  let d = 0;
  for (let k = open; k < toks.length; k++) {
    if (toks[k].text === '(') d++;
    else if (toks[k].text === ')' && --d === 0) return k;
  }
  return -1;
}

function hasDepth0(toks: Token[], words: string[]): boolean {
  let d = 0;
  for (const t of toks) {
    if (t.text === '(') d++;
    else if (t.text === ')') d--;
    else if (d === 0 && t.kind === 'ident' && words.includes(t.lower)) return true;
  }
  return false;
}
