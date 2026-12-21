/** Lexical scopes for constant/generic evaluation and type lookup. */
import type { Declarations, TypeDecl, TypeRef, Value } from '../model/types';
import { evaluate } from '../parsers/vhdl/eval';
import { key } from './library';

interface ValueEntry {
  text?: string;
  value?: Value;
  state: 'pending' | 'evaluating' | 'done';
}

export class Scope {
  private values = new Map<string, ValueEntry>();
  private types = new Map<string, { decl: TypeDecl; scope: Scope }>();

  constructor(public parent?: Scope) {}

  /** a constant/generic whose value is computed lazily from its text, in this scope */
  defineText(name: string, text: string | undefined): void {
    this.values.set(key(name), { text, state: text === undefined ? 'done' : 'pending' });
  }
  defineValue(name: string, value: Value | undefined): void {
    this.values.set(key(name), { value, state: 'done' });
  }
  /** shadow a name with an unknown value (e.g. a for-generate loop variable) */
  defineUnknown(name: string): void {
    this.values.set(key(name), { state: 'done' });
  }
  defineType(decl: TypeDecl, scope: Scope = this): void {
    const k = key(decl.name);
    if (!this.types.has(k)) this.types.set(k, { decl, scope });
  }
  hasOwnValue(name: string): boolean {
    return this.values.has(key(name));
  }

  addDecls(decls: Declarations): void {
    for (const o of decls.objects) if (o.kind === 'constant') this.defineText(o.name, o.value);
    for (const t of decls.types) this.defineType(t);
  }

  lookup(name: string): Value | undefined {
    const k = key(name);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let s: Scope | undefined = this;
    while (s) {
      const e = s.values.get(k);
      if (e) return s.resolve(e);
      s = s.parent;
    }
    return undefined;
  }

  private resolve(e: ValueEntry): Value | undefined {
    if (e.state === 'done') return e.value;
    if (e.state === 'evaluating') return undefined; // cycle
    e.state = 'evaluating';
    e.value = evaluate(e.text, (n) => this.lookup(n));
    e.state = 'done';
    return e.value;
  }

  lookupType(name: string): { decl: TypeDecl; scope: Scope } | undefined {
    const k = key(name);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let s: Scope | undefined = this;
    while (s) {
      const t = s.types.get(k);
      if (t) return t;
      s = s.parent;
    }
    return undefined;
  }

  evaluate(text: string | undefined): Value | undefined {
    return evaluate(text, (n) => this.lookup(n));
  }
  evaluateInt(text: string | undefined): number | undefined {
    const v = this.evaluate(text);
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  }
}

// ---------------------------------------------------------------- type widths

const SCALAR_1BIT = new Set(['std_logic', 'std_ulogic', 'bit', 'boolean', 'sl']);
const INTEGER_TYPES = new Set(['integer', 'natural', 'positive', 'real', 'time']);
const VECTOR_TYPES = new Set([
  'std_logic_vector', 'std_ulogic_vector', 'unsigned', 'signed', 'bit_vector', 'u_unsigned', 'u_signed',
  'ufixed', 'sfixed', 'float', 'boolean_vector', 'integer_vector', 'slv',
]);

export interface WidthInfo {
  isBus: boolean;
  width?: number;
  widthLabel?: string;
}

/** Compute bus-ness and width label (`[31:0]`, or `[DATA_W-1:0]` when not resolvable). */
export function widthOf(type: TypeRef | undefined, scope: Scope, depth = 0): WidthInfo {
  if (!type || depth > 16) return { isBus: false };
  if (type.range) {
    const l = scope.evaluateInt(type.range.left);
    const r = scope.evaluateInt(type.range.right);
    if (INTEGER_TYPES.has(type.base)) return { isBus: true };
    const ls = l !== undefined ? String(l) : type.range.left;
    const rs = r !== undefined ? String(r) : type.range.right;
    const info: WidthInfo = { isBus: true, widthLabel: `[${ls}:${rs}]` };
    if (l !== undefined && r !== undefined) {
      info.width = Math.abs(l - r) + 1;
      if (info.width === 1 && !VECTOR_TYPES.has(type.base)) info.isBus = false;
    }
    return info;
  }
  if (SCALAR_1BIT.has(type.base)) return { isBus: false, width: 1 };
  if (INTEGER_TYPES.has(type.base)) return { isBus: true };
  const t = scope.lookupType(type.base);
  if (t) {
    switch (t.decl.kind) {
      case 'subtype':
        return widthOf(t.decl.type, t.scope, depth + 1);
      case 'enum':
        return { isBus: false };
      default:
        return { isBus: true };
    }
  }
  return { isBus: VECTOR_TYPES.has(type.base) || !type.base.startsWith('std_') };
}
