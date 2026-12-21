/**
 * Small constant-expression evaluator for VHDL generics/constants/ranges.
 * Handles integer arithmetic, booleans, relations, chars/strings, `pkg.NAME` and a
 * few well-known width helpers. Returns undefined whenever it is not sure.
 */
import type { Value } from '../../model/types';
import { lex, type Token } from './lexer';

export type Env = (name: string) => Value | undefined;

const CLOG2_NAMES = new Set(['clog2', 'ceil_log2', 'log2ceil', 'ceillog2', 'log2_ceil', 'clogb2', 'f_clog2', 'ceil_log']);

export function evaluate(text: string | undefined, env: Env): Value | undefined {
  if (text === undefined || text.trim() === '') return undefined;
  const toks = lex(text).tokens.filter((t) => t.kind !== 'eof');
  const p = new ExprParser(toks, env);
  try {
    const v = p.parseExpr(0);
    if (p.pos !== toks.length) return undefined;
    return v;
  } catch {
    return undefined;
  }
}

export function evaluateInt(text: string | undefined, env: Env): number | undefined {
  const v = evaluate(text, env);
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

class Unknown extends Error {}

// binary operator precedence (higher binds tighter)
const BIN: Record<string, number> = {
  and: 1, or: 1, nand: 1, nor: 1, xor: 1, xnor: 1,
  '=': 2, '/=': 2, '<': 2, '<=': 2, '>': 2, '>=': 2,
  sll: 3, srl: 3, sla: 3, sra: 3, rol: 3, ror: 3,
  '+': 4, '-': 4, '&': 4,
  '*': 6, '/': 6, mod: 6, rem: 6,
  '**': 7,
};

class ExprParser {
  pos = 0;
  constructor(
    private toks: Token[],
    private env: Env,
  ) {}

  private peek(): Token | undefined {
    return this.toks[this.pos];
  }
  private opKey(t: Token | undefined): string | undefined {
    if (!t) return undefined;
    return t.kind === 'ident' ? t.lower : t.kind === 'op' ? t.text : undefined;
  }

  parseExpr(minPrec: number): Value {
    let left = this.parseUnary();
    for (;;) {
      const key = this.opKey(this.peek());
      if (!key || !(key in BIN)) break;
      const prec = BIN[key];
      if (prec < minPrec) break;
      this.pos++;
      const right = this.parseExpr(key === '**' ? prec : prec + 1);
      left = applyBin(key, left, right);
    }
    return left;
  }

  private parseUnary(): Value {
    const t = this.peek();
    const key = this.opKey(t);
    if (key === '-' || key === '+') {
      this.pos++;
      const v = this.parseExpr(5);
      if (typeof v !== 'number') throw new Unknown();
      return key === '-' ? -v : v;
    }
    if (key === 'not') {
      this.pos++;
      const v = this.parseExpr(7);
      if (typeof v !== 'boolean') throw new Unknown();
      return !v;
    }
    if (key === 'abs') {
      this.pos++;
      const v = this.parseExpr(7);
      if (typeof v !== 'number') throw new Unknown();
      return Math.abs(v);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Value {
    const t = this.toks[this.pos++];
    if (!t) throw new Unknown();
    switch (t.kind) {
      case 'number':
        return parseNumber(t.text);
      case 'char':
        return t.text;
      case 'string':
        return t.text.slice(1, -1).replace(/""/g, '"');
      case 'bitstring':
        return t.text;
      case 'op':
        if (t.text === '(') {
          const v = this.parseExpr(0);
          if (this.toks[this.pos++]?.text !== ')') throw new Unknown();
          return v;
        }
        throw new Unknown();
      case 'ident': {
        // selected name: keep the last segment (pkg.CONST, work.pkg.CONST)
        let name = t.lower;
        while (this.peek()?.text === '.' && this.toks[this.pos + 1]?.kind === 'ident') {
          this.pos++;
          name = this.toks[this.pos++].lower;
        }
        if (this.peek()?.text === "'") throw new Unknown(); // attributes not supported
        if (this.peek()?.text === '(') {
          this.pos++;
          const args: Value[] = [this.parseExpr(0)];
          while (this.peek()?.text === ',') {
            this.pos++;
            args.push(this.parseExpr(0));
          }
          if (this.toks[this.pos++]?.text !== ')') throw new Unknown();
          return callFn(name, args);
        }
        if (name === 'true') return true;
        if (name === 'false') return false;
        const v = this.env(name);
        if (v === undefined) throw new Unknown();
        return v;
      }
      default:
        throw new Unknown();
    }
  }
}

function parseNumber(text: string): number {
  const s = text.replace(/_/g, '');
  const based = /^(\d+)[#:]([0-9a-fA-F.]+)[#:](?:[eE]\+?(\d+))?$/.exec(s);
  if (based) {
    const base = parseInt(based[1], 10);
    let v = parseInt(based[2], base);
    if (based[3]) v *= Math.pow(base, parseInt(based[3], 10));
    return v;
  }
  const v = Number(s);
  if (Number.isNaN(v)) throw new Unknown();
  return v;
}

function applyBin(op: string, a: Value, b: Value): Value {
  if (op === '=' ) return a === b;
  if (op === '/=') return a !== b;
  if (typeof a === 'number' && typeof b === 'number') {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/':
        if (b === 0) throw new Unknown();
        return Math.trunc(a / b);
      case 'mod': {
        if (b === 0) throw new Unknown();
        const r = a % b;
        return r !== 0 && Math.sign(r) !== Math.sign(b) ? r + b : r;
      }
      case 'rem':
        if (b === 0) throw new Unknown();
        return a % b;
      case '**': return Math.pow(a, b);
      case '<': return a < b;
      case '<=': return a <= b;
      case '>': return a > b;
      case '>=': return a >= b;
    }
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    switch (op) {
      case 'and': return a && b;
      case 'or': return a || b;
      case 'nand': return !(a && b);
      case 'nor': return !(a || b);
      case 'xor': return a !== b;
      case 'xnor': return a === b;
    }
  }
  if (op === '&' && typeof a === 'string' && typeof b === 'string') return a + b;
  throw new Unknown();
}

function callFn(name: string, args: Value[]): Value {
  const nums = args.every((a) => typeof a === 'number') ? (args as number[]) : undefined;
  if (nums) {
    if (CLOG2_NAMES.has(name) && nums.length === 1) return nums[0] <= 1 ? 0 : Math.ceil(Math.log2(nums[0]) - 1e-12);
    if ((name === 'maximum' || name === 'max') && nums.length >= 2) return Math.max(...nums);
    if ((name === 'minimum' || name === 'min') && nums.length >= 2) return Math.min(...nums);
    if ((name === 'integer' || name === 'natural' || name === 'positive') && nums.length === 1) return nums[0];
  }
  throw new Unknown();
}

/** Display a value as VHDL-like text */
export function formatValue(v: Value): string {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  return v;
}
