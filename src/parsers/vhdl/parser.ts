/**
 * Error-tolerant structural VHDL parser.
 *
 * It extracts only what the structural viewer needs (design units, interfaces,
 * declarations, concurrent statements). Process bodies and subprograms are not
 * fully parsed: their token streams are scanned for read/written names.
 * On any unexpected construct it records a diagnostic with file:line, skips to a
 * synchronization point (`;` at paren depth 0, or the matching `end`) and goes on.
 */
import type {
  ArchitectureUnit,
  AssignStmt,
  Association,
  BindingSpec,
  ComponentDecl,
  ConcurrentStmt,
  ConfigurationUnit,
  ContextClause,
  Declarations,
  Diagnostic,
  EntityUnit,
  GenerateBranch,
  GenerateStmt,
  InstanceStmt,
  InterfaceItem,
  PackageUnit,
  ParseResult,
  PortDir,
  ProcessStmt,
  RangeExpr,
  SourceLoc,
  TypeDecl,
  TypeRef,
} from '../../model/types';
import { lex, RESERVED, type Comment, type Token } from './lexer';
import { classifyActual, collectNames, joinTokens, CONVERSION_FUNCTIONS } from './expr';

/** synthesis attributes that mark an architecture as a black-box stub (Vivado / Synplify IP stubs) */
const BLACK_BOX_ATTRS = new Set(['syn_black_box', 'black_box']);

class ParseError extends Error {
  constructor(
    message: string,
    public tok: Token,
  ) {
    super(message);
  }
}

const DECL_START = new Set([
  'signal',
  'constant',
  'variable',
  'shared',
  'alias',
  'type',
  'subtype',
  'component',
  'function',
  'procedure',
  'pure',
  'impure',
  'attribute',
  'file',
  'use',
  'group',
  'disconnect',
  'package',
  'for',
]);

/** keywords that end a parenthesized group whose ')' is missing */
const GROUP_STOP = new Set([
  'end', 'begin', 'architecture', 'entity', 'package', 'component', 'process', 'generate', 'library', 'use',
  'port', 'generic', 'map', 'configuration',
]);

const MODES = new Set(['in', 'out', 'inout', 'buffer', 'linkage']);

export function emptyDecls(): Declarations {
  return { objects: [], types: [], components: [], bindings: [] };
}

export function parseVhdl(src: string, file: string): ParseResult {
  return new VhdlParser(src, file).parseFile();
}

class VhdlParser {
  private toks: Token[];
  private pos = 0;
  private diags: Diagnostic[] = [];
  private trailingByLine = new Map<number, Comment>();
  private ownLineByLine = new Map<number, Comment>();
  private ctx: ContextClause = { libraries: [], uses: [] };

  constructor(
    src: string,
    private file: string,
  ) {
    const { tokens, comments } = lex(src);
    this.toks = tokens;
    for (const c of comments) {
      if (c.trailing) {
        if (!this.trailingByLine.has(c.line)) this.trailingByLine.set(c.line, c);
      } else {
        this.ownLineByLine.set(c.endLine, c);
      }
    }
  }

  // ------------------------------------------------------------ token helpers

  private peek(k = 0): Token {
    return this.toks[Math.min(this.pos + k, this.toks.length - 1)];
  }
  private next(): Token {
    const t = this.toks[this.pos];
    if (this.pos < this.toks.length - 1) this.pos++;
    return t;
  }
  private eof(): boolean {
    return this.peek().kind === 'eof';
  }
  /** match identifier/keyword (lower-case) or operator text */
  private is(word: string, k = 0): boolean {
    const t = this.peek(k);
    return t.kind === 'ident' ? t.lower === word : t.kind === 'op' && t.text === word;
  }
  private accept(word: string): boolean {
    if (this.is(word)) {
      this.next();
      return true;
    }
    return false;
  }
  private expect(word: string): Token {
    if (this.is(word)) return this.next();
    throw new ParseError(`expected '${word}' but found '${this.peek().text || 'end of file'}'`, this.peek());
  }
  private isName(k = 0): boolean {
    const t = this.peek(k);
    return t.kind === 'ident' && !RESERVED.has(t.lower);
  }
  private expectName(): Token {
    if (this.isName()) return this.next();
    throw new ParseError(`expected identifier but found '${this.peek().text || 'end of file'}'`, this.peek());
  }
  private loc(t: Token): SourceLoc {
    return { file: this.file, line: t.line, col: t.col };
  }
  private warn(code: Diagnostic['code'], message: string, t: Token, severity: Diagnostic['severity'] = 'warning') {
    this.diags.push({ severity, code, message, loc: this.loc(t) });
  }

  /** consume up to and including the next `;` at paren depth 0 */
  private skipToSemicolon(): void {
    let depth = 0;
    while (!this.eof()) {
      const t = this.next();
      if (t.kind !== 'op') continue;
      if (t.text === '(') depth++;
      else if (t.text === ')') depth = Math.max(0, depth - 1);
      else if (t.text === ';' && depth === 0) return;
    }
  }

  /** tokens up to (not including) one of the stop words at depth 0; does not consume the stop */
  private collectUntil(stops: Set<string>): Token[] {
    const out: Token[] = [];
    let depth = 0;
    while (!this.eof()) {
      const t = this.peek();
      if (depth === 0) {
        const key = t.kind === 'ident' ? t.lower : t.text;
        if ((t.kind === 'ident' || t.kind === 'op') && stops.has(key)) break;
      }
      if (t.kind === 'op') {
        if (t.text === '(') depth++;
        else if (t.text === ')') {
          if (depth === 0) break;
          depth--;
        }
      }
      out.push(this.next());
    }
    return out;
  }

  /**
   * Consume a parenthesized group and return its inner tokens split at depth-0 separators.
   * A missing `)` is detected at a `;` (association lists) or at a keyword that cannot appear
   * inside the group; the group then ends there with an error and the stop token is not consumed.
   */
  private parenGroup(sep: string): Token[][] {
    const open = this.expect('(');
    const parts: Token[][] = [[]];
    let depth = 0;
    while (!this.eof()) {
      const t = this.peek();
      if (t.kind === 'op' && t.text === ';' && sep !== ';') {
        this.warn('parse-error', `missing ')' for '(' at line ${open.line}`, t, 'error');
        break;
      }
      if (depth === 0 && t.kind === 'ident' && GROUP_STOP.has(t.lower)) {
        this.warn('parse-error', `missing ')' for '(' at line ${open.line}`, t, 'error');
        break;
      }
      this.next();
      if (t.kind === 'op') {
        if (t.text === '(') depth++;
        else if (t.text === ')') {
          if (depth === 0) break;
          depth--;
        } else if (t.text === sep && depth === 0) {
          parts.push([]);
          continue;
        }
      }
      parts[parts.length - 1].push(t);
    }
    if (parts.length && parts[parts.length - 1].length === 0) parts.pop();
    return parts;
  }

  private commentFor(firstLine: number, lastLine: number): string | undefined {
    for (let l = lastLine; l >= firstLine; l--) {
      const c = this.trailingByLine.get(l);
      if (c && c.text) return c.text;
    }
    // own-line comment block directly above
    const lines: string[] = [];
    let l = firstLine - 1;
    while (this.ownLineByLine.has(l)) {
      const c = this.ownLineByLine.get(l)!;
      if (c.text && !/^[-=*#~_ ]*$/.test(c.text)) lines.unshift(c.text);
      l = c.line - 1;
    }
    return lines.length ? lines.join(' ') : undefined;
  }

  private takeContext(): ContextClause {
    const c = this.ctx;
    this.ctx = { libraries: [], uses: [] };
    return c;
  }

  // ------------------------------------------------------------ file level

  parseFile(): ParseResult {
    const units: ParseResult['units'] = [];
    while (!this.eof()) {
      const t = this.peek();
      const start = this.pos;
      try {
        if (this.is('library')) {
          this.next();
          for (const part of this.collectUntil(new Set([';'])))
            if (part.kind === 'ident') this.ctx.libraries.push(part.lower);
          this.accept(';');
        } else if (this.is('use')) {
          this.parseUse();
        } else if (this.is('context')) {
          if (this.is('is', 2)) this.skipContextDecl();
          else this.skipToSemicolon();
        } else if (this.is('entity')) {
          units.push(this.parseEntity());
        } else if (this.is('architecture')) {
          units.push(this.parseArchitecture());
        } else if (this.is('package')) {
          if (this.is('body', 1)) units.push(this.parsePackage(true));
          else if (this.is('new', 3)) this.skipToSemicolon();
          else units.push(this.parsePackage(false));
        } else if (this.is('configuration')) {
          units.push(this.parseConfiguration());
        } else {
          this.warn('parse-skipped', `unexpected '${t.text}' at design-unit level; skipped`, t);
          this.skipToSemicolon();
        }
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        this.warn('parse-error', e.message, e.tok, 'error');
        if (this.pos === start) this.next();
        this.recoverToUnit();
      }
    }
    return { file: this.file, language: 'vhdl', units, diagnostics: this.diags };
  }

  /** after a unit-level failure: skip to the next design-unit keyword at the start of a statement */
  private recoverToUnit(): void {
    let prevSemi = true;
    while (!this.eof()) {
      const t = this.peek();
      if (
        prevSemi &&
        t.kind === 'ident' &&
        ['entity', 'architecture', 'package', 'configuration', 'library', 'use'].includes(t.lower)
      )
        return;
      prevSemi = t.kind === 'op' && t.text === ';';
      this.next();
    }
  }

  private parseUse(): void {
    this.expect('use');
    for (const part of this.parenless(this.collectUntil(new Set([';'])))) {
      const name = part.map((x) => x.lower).join('');
      if (name) this.ctx.uses.push(name);
    }
    this.accept(';');
  }

  private parenless(toks: Token[]): Token[][] {
    const parts: Token[][] = [[]];
    for (const t of toks) {
      if (t.kind === 'op' && t.text === ',') parts.push([]);
      else parts[parts.length - 1].push(t);
    }
    return parts;
  }

  /** VHDL-2008 context declaration: `context c is <clauses> end [context] [c];` */
  private skipContextDecl(): void {
    while (!this.eof()) {
      if (this.is('end')) {
        this.skipToSemicolon();
        return;
      }
      this.next();
    }
  }

  // ------------------------------------------------------------ entity

  private parseEntity(): EntityUnit {
    const kw = this.expect('entity');
    const name = this.expectName();
    const comment = this.commentFor(kw.line, kw.line);
    this.expect('is');
    const unit: EntityUnit = {
      unit: 'entity',
      name: name.text,
      context: this.takeContext(),
      generics: [],
      ports: [],
      decls: emptyDecls(),
      comment,
      loc: this.loc(kw),
    };
    while (!this.eof()) {
      if (this.is('generic') && this.is('(', 1)) {
        this.next();
        unit.generics = this.parseInterfaceList('generic');
        this.accept(';');
      } else if (this.is('port') && this.is('(', 1)) {
        this.next();
        unit.ports = this.parseInterfaceList('port');
        this.accept(';');
      } else if (this.is('begin')) {
        this.next();
        this.parseConcurrentStatements('entity'); // passive statements: discarded
      } else if (this.is('end')) {
        this.skipToSemicolon();
        break;
      } else {
        this.parseDeclarationOrSkip(unit.decls);
      }
    }
    return unit;
  }

  private parseInterfaceList(kind: 'generic' | 'port'): InterfaceItem[] {
    const elems = this.parenGroup(';');
    const items: InterfaceItem[] = [];
    // the `;` / `)` delimiter of each element is consumed by parenGroup; use the token after the element for line info
    for (let ei = 0; ei < elems.length; ei++) {
      const el = elems[ei];
      if (!el.length) continue;
      const lastLine = this.delimiterLine(el);
      try {
        items.push(...this.parseInterfaceElement(el, kind, lastLine));
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        this.warn('parse-error', `${kind} declaration: ${e.message}`, e.tok);
      }
    }
    return items;
  }

  /** line of the `;` or `)` that follows an element's last token */
  private delimiterLine(el: Token[]): number {
    const last = el[el.length - 1];
    const idx = this.toks.indexOf(last);
    const delim = idx >= 0 ? this.toks[idx + 1] : undefined;
    // a trailing comment belongs to the delimiter's line only if it's on the same line as the last token
    return delim && delim.line === last.line ? delim.line : last.line;
  }

  private parseInterfaceElement(el: Token[], kind: 'generic' | 'port', lastLine: number): InterfaceItem[] {
    let i = 0;
    const low = (k: number) => (el[k] ? (el[k].kind === 'ident' ? el[k].lower : el[k].text) : '');
    if (['constant', 'signal', 'variable', 'file'].includes(low(0))) i++;
    // VHDL-2008 generic types / subprograms / packages
    if (kind === 'generic' && ['type', 'function', 'procedure', 'impure', 'pure', 'package'].includes(low(i))) {
      let special = low(i) as 'type' | 'function' | 'procedure' | 'package' | 'impure' | 'pure';
      if (special === 'impure' || special === 'pure') {
        i++;
        special = low(i) as 'function';
      }
      const nameTok = el[i + 1];
      if (!nameTok) throw new ParseError('incomplete generic', el[0]);
      return [
        {
          name: nameTok.text,
          kind,
          dir: 'in',
          type: { text: joinTokens(el.slice(i)), base: special },
          special: special as InterfaceItem['special'],
          comment: this.commentFor(el[0].line, lastLine),
          loc: this.loc(nameTok),
        },
      ];
    }
    const names: Token[] = [];
    while (i < el.length) {
      const t = el[i];
      if (t.kind !== 'ident') throw new ParseError(`expected identifier but found '${t.text}'`, t);
      names.push(t);
      i++;
      if (low(i) === ',') {
        i++;
        continue;
      }
      break;
    }
    if (low(i) !== ':') throw new ParseError(`expected ':' but found '${el[i]?.text ?? ')'}'`, el[i] ?? el[el.length - 1]);
    i++;
    let dir: PortDir = 'in';
    if (MODES.has(low(i))) {
      dir = low(i) as PortDir;
      i++;
    }
    let j = i;
    let depth = 0;
    for (; j < el.length; j++) {
      const t = el[j];
      if (t.kind === 'op' && t.text === '(') depth++;
      else if (t.kind === 'op' && t.text === ')') depth--;
      else if (depth === 0 && ((t.kind === 'op' && t.text === ':=') || (t.kind === 'ident' && t.lower === 'bus')))
        break;
    }
    const typeToks = el.slice(i, j);
    if (!typeToks.length) throw new ParseError('missing type', el[i] ?? el[el.length - 1]);
    let def: string | undefined;
    const assignIdx = el.findIndex((t, k) => k >= j && t.kind === 'op' && t.text === ':=');
    if (assignIdx >= 0) def = joinTokens(el.slice(assignIdx + 1));
    const type = parseTypeRef(typeToks);
    const comment = this.commentFor(el[0].line, lastLine);
    return names.map((n) => ({ name: n.text, kind, dir, type, default: def, comment, loc: this.loc(n) }));
  }

  // ------------------------------------------------------------ declarations

  private parseDeclarationOrSkip(decls: Declarations): void {
    const t = this.peek();
    const start = this.pos;
    try {
      if (!this.parseDeclaration(decls)) {
        this.warn('parse-skipped', `unsupported declaration starting with '${t.text}'; skipped`, t);
        this.skipToSemicolon();
      }
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.warn('parse-error', e.message, e.tok);
      if (this.pos === start) this.next();
      this.skipToSemicolon();
    }
  }

  /** parse declarations until `begin` / `end` (not consumed) */
  private parseDeclRegion(decls: Declarations): void {
    while (!this.eof() && !this.is('begin') && !this.is('end')) {
      this.parseDeclarationOrSkip(decls);
    }
  }

  private parseDeclaration(decls: Declarations): boolean {
    const t = this.peek();
    if (t.kind !== 'ident') return false;
    switch (t.lower) {
      case 'signal':
      case 'constant':
      case 'variable':
      case 'shared': {
        if (t.lower === 'shared') this.next();
        const kwTok = this.next();
        const kind = kwTok.lower === 'shared' ? 'variable' : (kwTok.lower as 'signal' | 'constant' | 'variable');
        const names: Token[] = [this.expectName()];
        while (this.accept(',')) names.push(this.expectName());
        this.expect(':');
        const typeToks = this.collectUntil(new Set([':=', ';', 'register', 'bus']));
        while (this.is('register') || this.is('bus')) this.next();
        let value: string | undefined;
        if (this.accept(':=')) value = joinTokens(this.collectUntil(new Set([';'])));
        const endTok = this.peek();
        this.expect(';');
        const type = parseTypeRef(typeToks);
        const comment = this.commentFor(t.line, endTok.line);
        for (const n of names) decls.objects.push({ name: n.text, kind, type, value, comment, loc: this.loc(n) });
        return true;
      }
      case 'alias': {
        this.next();
        const name = this.next();
        let type: TypeRef | undefined;
        if (this.accept(':')) type = parseTypeRef(this.collectUntil(new Set(['is'])));
        this.expect('is');
        const target = this.collectUntil(new Set([';', '[']));
        this.skipToSemicolon();
        decls.objects.push({ name: name.text, kind: 'alias', type, value: joinTokens(target), loc: this.loc(name) });
        return true;
      }
      case 'type':
        this.parseTypeDecl(decls);
        return true;
      case 'subtype': {
        this.next();
        const name = this.expectName();
        this.expect('is');
        const ind = this.collectUntil(new Set([';']));
        this.expect(';');
        const type = parseTypeRef(ind);
        decls.types.push({
          name: name.text,
          kind: 'subtype',
          type,
          range: type.range,
          text: joinTokens(ind),
          loc: this.loc(name),
        });
        return true;
      }
      case 'component':
        decls.components.push(this.parseComponent());
        return true;
      case 'function':
      case 'procedure':
      case 'pure':
      case 'impure':
        this.parseSubprogram();
        return true;
      case 'use':
        this.parseUse();
        return true;
      case 'attribute':
        // `attribute syn_black_box of stub : architecture is true;` marks a synthesis stub (IP core)
        if (BLACK_BOX_ATTRS.has(this.peek(1).lower) && this.is('of', 2) && this.is(':', 4) && this.is('architecture', 5) && this.is('is', 6) && this.is('true', 7))
          decls.blackBox = true;
        this.skipToSemicolon();
        return true;
      case 'file':
      case 'group':
      case 'disconnect':
        this.skipToSemicolon();
        return true;
      case 'package':
        // nested package declaration / instantiation (2008)
        if (this.is('new', 3)) this.skipToSemicolon();
        else this.skipNested(['package']);
        return true;
      case 'for': {
        // configuration specification: for u1, u2 : comp use entity lib.ent(arch);
        const b = this.parseBindingSpec();
        if (b) decls.bindings.push(b);
        if (this.is('end') && this.is('for', 1)) this.skipToSemicolon();
        return true;
      }
      default:
        return false;
    }
  }

  private parseTypeDecl(decls: Declarations): void {
    this.expect('type');
    const name = this.expectName();
    if (this.accept(';')) return; // incomplete type declaration
    this.expect('is');
    const loc = this.loc(name);
    if (this.is('(')) {
      const lits = this.parenGroup(',').map((p) => joinTokens(p));
      this.accept(';');
      decls.types.push({ name: name.text, kind: 'enum', literals: lits, text: `(${lits.join(', ')})`, loc });
      return;
    }
    if (this.is('array')) {
      this.next();
      const idx = this.parenGroup(',');
      this.expect('of');
      const elemToks = this.collectUntil(new Set([';']));
      this.accept(';');
      const range = idx.length ? parseRange(idx[0]) : undefined;
      decls.types.push({
        name: name.text,
        kind: 'array',
        range,
        type: parseTypeRef(elemToks),
        text: `array (${idx.map((p) => joinTokens(p)).join(', ')}) of ${joinTokens(elemToks)}`,
        loc,
      });
      return;
    }
    if (this.is('record')) {
      this.next();
      const fields: { name: string; type: TypeRef }[] = [];
      while (!this.eof() && !this.is('end')) {
        const names = [this.expectName()];
        while (this.accept(',')) names.push(this.expectName());
        this.expect(':');
        const ft = parseTypeRef(this.collectUntil(new Set([';'])));
        this.expect(';');
        for (const n of names) fields.push({ name: n.text, type: ft });
      }
      this.skipToSemicolon(); // end record [name];
      decls.types.push({ name: name.text, kind: 'record', fields, text: 'record', loc });
      return;
    }
    if (this.is('range')) {
      this.next();
      const r = this.collectUntil(new Set([';', 'units']));
      if (this.is('units')) this.skipNested(['units']);
      else this.accept(';');
      decls.types.push({ name: name.text, kind: 'range', range: parseRange(r), text: `range ${joinTokens(r)}`, loc });
      return;
    }
    if (this.is('protected')) {
      this.skipNested(['protected']);
      decls.types.push({ name: name.text, kind: 'other', text: 'protected', loc });
      return;
    }
    const rest = this.collectUntil(new Set([';']));
    this.accept(';');
    decls.types.push({ name: name.text, kind: 'other', text: joinTokens(rest), loc });
  }

  private parseComponent(): ComponentDecl {
    const kw = this.expect('component');
    const name = this.expectName();
    this.accept('is');
    const comp: ComponentDecl = { name: name.text, generics: [], ports: [], loc: this.loc(kw) };
    while (!this.eof() && !this.is('end')) {
      if (this.is('generic') && this.is('(', 1)) {
        this.next();
        comp.generics = this.parseInterfaceList('generic');
        this.accept(';');
      } else if (this.is('port') && this.is('(', 1)) {
        this.next();
        comp.ports = this.parseInterfaceList('port');
        this.accept(';');
      } else {
        throw new ParseError(`unexpected '${this.peek().text}' in component declaration`, this.peek());
      }
    }
    this.skipToSemicolon(); // end component [name];
    return comp;
  }

  /** function/procedure declaration or body; bodies are skipped */
  private parseSubprogram(): void {
    if (this.subprogramHasBody()) {
      // advance to the `is` that opens the body
      this.collectUntil(new Set(['is']));
      this.expect('is');
      this.skipBody(['subprogram']);
    } else {
      this.skipToSemicolon();
    }
  }

  /** lookahead: does the subprogram at the cursor have a body (`is` before `;` at depth 0, not `is new`)? */
  private subprogramHasBody(from = this.pos): boolean {
    let depth = 0;
    for (let k = from; k < this.toks.length; k++) {
      const t = this.toks[k];
      if (t.kind === 'eof') return false;
      if (t.kind === 'op') {
        if (t.text === '(') depth++;
        else if (t.text === ')') depth--;
        else if (t.text === ';' && depth === 0) return false;
      } else if (t.kind === 'ident' && depth === 0 && t.lower === 'is') {
        const n1 = this.toks[k + 1];
        return !(n1 && n1.lower === 'new');
      }
    }
    return false;
  }

  /**
   * Skip a construct body: cursor is right after its opening header.
   * `stack` holds the already-open construct(s). Every `end ...;` closes one level.
   */
  private skipBody(stack: string[]): void {
    while (!this.eof() && stack.length) {
      const t = this.peek();
      if (t.kind === 'ident') {
        switch (t.lower) {
          case 'end':
            this.skipToSemicolon();
            stack.pop();
            continue;
          case 'if':
          case 'case':
          case 'loop':
          case 'record':
          case 'units':
          case 'protected':
          case 'process':
          case 'block':
          case 'generate':
            stack.push(t.lower);
            break;
          case 'component':
            if (!this.is(':', -1)) stack.push('component');
            break;
          case 'function':
          case 'procedure':
            if (this.subprogramHasBody()) {
              this.collectUntil(new Set(['is']));
              this.next();
              stack.push('subprogram');
              continue;
            }
            break;
        }
      }
      this.next();
    }
  }

  /** skip a construct starting at the cursor whose first token opens it, e.g. `package x is ... end;` */
  private skipNested(open: string[]): void {
    this.next(); // opening keyword
    if (open[0] === 'package') {
      this.collectUntil(new Set(['is']));
      this.accept('is');
    }
    this.skipBody([...open]);
  }

  private parseBindingSpec(): BindingSpec | undefined {
    const kw = this.expect('for');
    const labelToks = this.collectUntil(new Set([':', ';']));
    if (!this.accept(':')) {
      this.skipToSemicolon();
      return undefined;
    }
    const comp = this.collectUntil(new Set(['use', ';', 'for', 'end']));
    if (!this.accept('use')) {
      this.accept(';');
      return undefined;
    }
    let spec: BindingSpec | undefined;
    if (this.accept('entity')) {
      const nameToks = this.collectUntil(new Set(['(', ';', 'generic', 'port']));
      const parts = nameToks.filter((x) => x.kind === 'ident').map((x) => x.text);
      let arch: string | undefined;
      if (this.is('(')) {
        const g = this.parenGroup(',');
        arch = g[0] ? joinTokens(g[0]) : undefined;
      }
      spec = {
        labels: labelToks.filter((x) => x.kind === 'ident').map((x) => x.lower),
        component: comp.filter((x) => x.kind === 'ident').map((x) => x.text).pop() ?? '',
        entity: parts[parts.length - 1] ?? '',
        lib: parts.length > 1 ? parts[0].toLowerCase() : undefined,
        arch,
        loc: this.loc(kw),
      };
    }
    this.skipToSemicolon();
    return spec;
  }

  // ------------------------------------------------------------ architecture

  private parseArchitecture(): ArchitectureUnit {
    const kw = this.expect('architecture');
    const name = this.expectName();
    this.expect('of');
    const ent = this.expectName();
    this.expect('is');
    const unit: ArchitectureUnit = {
      unit: 'architecture',
      name: name.text,
      entity: ent.text,
      context: this.takeContext(),
      decls: emptyDecls(),
      body: [],
      loc: this.loc(kw),
      endLine: kw.line,
    };
    this.parseDeclRegion(unit.decls);
    if (this.accept('begin')) {
      unit.body = this.parseConcurrentStatements('architecture');
    }
    unit.endLine = this.peek().line;
    if (this.is('end')) this.skipToSemicolon();
    return unit;
  }

  /**
   * Parse concurrent statements until a terminator for the given context:
   *  - architecture/entity/block: `end` (followed by `;`, keyword of the construct, or a name)
   *  - generate: `end`, `elsif`, `else`, `when`
   */
  private parseConcurrentStatements(ctx: 'architecture' | 'entity' | 'block' | 'generate'): ConcurrentStmt[] {
    const out: ConcurrentStmt[] = [];
    while (!this.eof()) {
      if (this.is('end')) {
        const n1 = this.peek(1);
        const closes =
          (n1.kind === 'op' && n1.text === ';') ||
          (n1.kind === 'ident' && !RESERVED.has(n1.lower)) ||
          (ctx === 'architecture' && n1.lower === 'architecture') ||
          (ctx === 'entity' && n1.lower === 'entity') ||
          (ctx === 'block' && n1.lower === 'block') ||
          (ctx === 'generate' && n1.lower === 'generate');
        if (closes) break;
        this.warn('parse-skipped', `unexpected 'end ${n1.text}'; skipped`, this.peek());
        this.skipToSemicolon();
        continue;
      }
      if (ctx === 'generate' && (this.is('elsif') || this.is('else') || this.is('when'))) break;
      const start = this.pos;
      const startTok = this.peek();
      try {
        const st = this.parseConcurrentStatement();
        if (st) out.push(st);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        this.warn('parse-error', e.message, e.tok);
        if (this.pos === start) this.next();
        this.skipToSemicolon();
      }
      if (this.pos === start) {
        // safety: guarantee progress
        this.warn('parse-skipped', `could not parse statement starting with '${startTok.text}'`, startTok);
        this.skipToSemicolon();
      }
    }
    return out;
  }

  private parseConcurrentStatement(): ConcurrentStmt | undefined {
    let label: Token | undefined;
    if (this.peek().kind === 'ident' && this.is(':', 1) && !RESERVED.has(this.peek().lower)) {
      label = this.next();
      this.next();
    }
    const t = this.peek();
    if (this.is('postponed')) this.next();
    if (this.is('process')) return this.parseProcess(label ?? t);
    if (this.is('assert')) {
      this.skipToSemicolon();
      return undefined;
    }
    if (label) {
      if (this.is('entity') || this.is('configuration') || this.is('component')) return this.parseInstance(label);
      if (this.is('block')) return this.parseBlock(label);
      if (this.is('for')) return this.parseForGenerate(label);
      if (this.is('if')) return this.parseIfGenerate(label);
      if (this.is('case')) return this.parseCaseGenerate(label);
      // component instantiation without the `component` keyword: `u1 : comp [generic map] [port map] ;`
      if (this.isName()) {
        let k = 1;
        while (this.is('.', k) && this.peek(k + 1).kind === 'ident') k += 2;
        if (this.is('generic', k) || this.is('port', k) || this.is(';', k)) return this.parseInstance(label);
      }
    }
    return this.parseConcurrentAssign(label);
  }

  private parseInstance(label: Token): InstanceStmt {
    let kind: InstanceStmt['target']['kind'] = 'component';
    if (this.accept('entity')) kind = 'entity';
    else if (this.accept('configuration')) kind = 'configuration';
    else this.accept('component');
    const nameToks: Token[] = [this.expectName()];
    while (this.is('.') && this.peek(1).kind === 'ident') {
      this.next();
      nameToks.push(this.next());
    }
    let arch: string | undefined;
    if (kind === 'entity' && this.is('(')) {
      const g = this.parenGroup(',');
      arch = g[0] ? joinTokens(g[0]) : undefined;
    }
    const inst: InstanceStmt = {
      kind: 'instance',
      label: label.text,
      target: {
        kind,
        name: nameToks[nameToks.length - 1].text,
        lib: nameToks.length > 1 ? nameToks[0].lower : undefined,
        arch,
      },
      genericMap: [],
      portMap: [],
      loc: this.loc(label),
    };
    for (;;) {
      if (this.is('generic') && this.is('map', 1)) {
        this.next();
        this.next();
        inst.genericMap = this.parseAssocList();
      } else if (this.is('port') && this.is('map', 1)) {
        this.next();
        this.next();
        inst.portMap = this.parseAssocList();
      } else break;
    }
    if (!this.accept(';')) {
      this.warn('parse-error', `expected ';' after instance '${label.text}'`, this.peek());
      this.skipToSemicolon();
    }
    return inst;
  }

  private parseAssocList(): Association[] {
    const parts = this.parenGroup(',');
    const out: Association[] = [];
    for (const p of parts) {
      if (!p.length) continue;
      let depth = 0;
      let arrow = -1;
      for (let k = 0; k < p.length; k++) {
        const t = p[k];
        if (t.kind !== 'op') continue;
        if (t.text === '(') depth++;
        else if (t.text === ')') depth--;
        else if (t.text === '=>' && depth === 0) {
          arrow = k;
          break;
        }
      }
      let actualToks = arrow >= 0 ? p.slice(arrow + 1) : p;
      if (actualToks[0]?.lower === 'inertial') actualToks = actualToks.slice(1);
      const assoc: Association = { actual: classifyActual(actualToks), loc: this.loc(p[0]) };
      if (arrow >= 0) {
        const f = p.slice(0, arrow);
        assoc.formal = joinTokens(f);
        let base = f[0];
        // formal conversion: conv(port) => actual
        if (
          f.length === 4 &&
          f[1].text === '(' &&
          f[3].text === ')' &&
          f[2].kind === 'ident' &&
          CONVERSION_FUNCTIONS.has(f[0].lower)
        )
          base = f[2];
        assoc.formalBase = base?.lower;
        assoc.formalPartial = f.length > 1 && base === f[0];
      }
      out.push(assoc);
    }
    return out;
  }

  private parseBlock(label: Token): GenerateStmt {
    this.expect('block');
    if (this.is('(')) this.parenGroup(','); // guard expression
    this.accept('is');
    const branch: GenerateBranch = { decls: emptyDecls(), body: [], loc: this.loc(label) };
    // block header: generic/port clauses with maps; skip them
    while (this.is('generic') || this.is('port')) this.skipToSemicolon();
    this.parseDeclRegion(branch.decls);
    this.expect('begin');
    branch.body = this.parseConcurrentStatements('block');
    this.skipToSemicolon(); // end block [label];
    return { kind: 'generate', genKind: 'block', label: label.text, header: 'block', branches: [branch], loc: this.loc(label) };
  }

  /** body of a generate branch: optional declarations + `begin`, then statements, then optional `end [alt];` (2008) */
  private parseGenerateBody(branch: GenerateBranch): void {
    if (this.peek().kind === 'ident' && DECL_START.has(this.peek().lower) && !(this.is('for') && this.forIsGenerate())) {
      this.parseDeclRegion(branch.decls);
    }
    this.accept('begin');
    branch.body = this.parseConcurrentStatements('generate');
    // 2008: `end [alternative_label] ;` closing a branch (not `end generate`)
    if (this.is('end') && !this.is('generate', 1)) {
      const n1 = this.peek(1);
      if ((n1.kind === 'op' && n1.text === ';') || (this.isName(1) && this.is(';', 2))) this.skipToSemicolon();
    }
  }

  /** at `for`: is this a nested for-generate (`for i in ...`) rather than a configuration spec (`for u : c use`) */
  private forIsGenerate(): boolean {
    return this.is('in', 2);
  }

  private endGenerate(): void {
    if (this.is('end')) this.skipToSemicolon();
    else throw new ParseError(`expected 'end generate' but found '${this.peek().text}'`, this.peek());
  }

  private parseForGenerate(label: Token): GenerateStmt {
    const kw = this.expect('for');
    const v = this.expectName();
    this.expect('in');
    const rangeToks = this.collectUntil(new Set(['generate']));
    this.expect('generate');
    const branch: GenerateBranch = { decls: emptyDecls(), body: [], loc: this.loc(kw) };
    this.parseGenerateBody(branch);
    this.endGenerate();
    return {
      kind: 'generate',
      genKind: 'for',
      label: label.text,
      header: `for ${v.text} in ${joinTokens(rangeToks)}`,
      loopVar: v.lower,
      range: parseRange(rangeToks),
      branches: [branch],
      loc: this.loc(label),
    };
  }

  private altLabel(): string | undefined {
    if (this.isName() && this.is(':', 1)) {
      const l = this.next().text;
      this.next();
      return l;
    }
    return undefined;
  }

  private parseIfGenerate(label: Token): GenerateStmt {
    const kw = this.expect('if');
    const branches: GenerateBranch[] = [];
    let first: string | undefined;
    let alt = this.altLabel();
    let cond: Token[] | undefined = this.collectUntil(new Set(['generate']));
    this.expect('generate');
    for (;;) {
      const condText = cond ? joinTokens(cond) : undefined;
      if (first === undefined) first = condText;
      const br: GenerateBranch = { label: alt, condition: condText, decls: emptyDecls(), body: [], loc: this.loc(kw) };
      this.parseGenerateBody(br);
      branches.push(br);
      if (this.is('elsif')) {
        this.next();
        alt = this.altLabel();
        cond = this.collectUntil(new Set(['generate']));
        this.expect('generate');
        continue;
      }
      if (this.is('else')) {
        this.next();
        alt = this.altLabel();
        cond = undefined;
        this.expect('generate');
        continue;
      }
      break;
    }
    this.endGenerate();
    return {
      kind: 'generate',
      genKind: 'if',
      label: label.text,
      header: `if ${first ?? ''}`,
      branches,
      loc: this.loc(label),
    };
  }

  private parseCaseGenerate(label: Token): GenerateStmt {
    this.expect('case');
    const sel = this.collectUntil(new Set(['generate']));
    this.expect('generate');
    const branches: GenerateBranch[] = [];
    while (this.is('when')) {
      const w = this.next();
      const alt = this.altLabel();
      const choice = this.collectUntil(new Set(['=>']));
      this.expect('=>');
      const br: GenerateBranch = { label: alt, condition: joinTokens(choice), decls: emptyDecls(), body: [], loc: this.loc(w) };
      this.parseGenerateBody(br);
      branches.push(br);
    }
    this.endGenerate();
    return {
      kind: 'generate',
      genKind: 'case',
      label: label.text,
      header: `case ${joinTokens(sel)}`,
      selector: joinTokens(sel),
      branches,
      loc: this.loc(label),
    };
  }

  // ------------------------------------------------------------ process / assignments

  private parseProcess(labelOrKw: Token): ProcessStmt {
    const kw = this.expect('process');
    const isLabel = labelOrKw !== kw && labelOrKw.kind === 'ident' && labelOrKw.lower !== 'postponed';
    const sensitivity: string[] = [];
    if (this.is('(')) {
      for (const part of this.parenGroup(',')) {
        const n = part.find((x) => x.kind === 'ident' && x.lower !== 'all');
        if (n) sensitivity.push(n.lower);
      }
    }
    this.accept('is');
    const decls = emptyDecls();
    this.parseDeclRegion(decls);
    const locals = new Set(decls.objects.map((o) => o.name.toLowerCase()));
    this.expect('begin');
    const bodyStart = this.pos;
    // find the matching `end process`
    const stack = ['process'];
    while (!this.eof() && stack.length) {
      const t = this.peek();
      if (t.kind === 'ident') {
        if (t.lower === 'end') {
          stack.pop();
          if (!stack.length) break;
          this.skipToSemicolon();
          continue;
        }
        if (t.lower === 'if' || t.lower === 'case' || t.lower === 'loop') stack.push(t.lower);
      }
      this.next();
    }
    const body = this.toks.slice(bodyStart, this.pos);
    const endTok = this.peek();
    this.skipToSemicolon(); // end [postponed] process [label];
    const { reads, writes, partialWrites, clocks } = scanSequential(body, locals);
    for (const s of sensitivity) if (!reads.includes(s)) reads.push(s);
    return {
      kind: 'process',
      label: isLabel ? labelOrKw.text : undefined,
      sensitivity,
      reads,
      writes,
      partialWrites,
      clocks,
      loc: this.loc(isLabel ? labelOrKw : kw),
      endLine: endTok.line,
    };
  }

  private parseConcurrentAssign(label?: Token): AssignStmt | undefined {
    const first = this.peek();
    const toks = this.collectUntil(new Set([';']));
    if (!this.accept(';')) {
      throw new ParseError(`expected ';' but found '${this.peek().text}'`, this.peek());
    }
    if (!toks.length) return undefined;
    const reads: string[] = [];
    const writes: string[] = [];
    let partial = false;
    let form: AssignStmt['form'] = 'simple';
    const idx = (word: string, from = 0) => {
      let depth = 0;
      for (let k = from; k < toks.length; k++) {
        const t = toks[k];
        if (t.kind === 'op' && t.text === '(') depth++;
        else if (t.kind === 'op' && t.text === ')') depth--;
        else if (depth === 0 && (t.kind === 'ident' ? t.lower : t.text) === word) return k;
      }
      return -1;
    };
    const lhsNames = (lhs: Token[]) => {
      // target: name [(...)] [.field]  or aggregate (a, b)
      if (lhs[0]?.text === '(') return collectNames(lhs);
      partial = lhs.length > 1;
      return lhs[0] && lhs[0].kind === 'ident' ? [lhs[0].lower] : [];
    };
    if (toks[0].kind === 'ident' && toks[0].lower === 'with') {
      form = 'selected';
      const sel = idx('select');
      const arrow = idx('<=', sel + 1);
      if (sel < 0 || arrow < 0) throw new ParseError('malformed selected signal assignment', first);
      let tgtStart = sel + 1;
      if (toks[tgtStart]?.text === '?') tgtStart++;
      writes.push(...lhsNames(toks.slice(tgtStart, arrow)));
      reads.push(...collectNames(toks.slice(1, sel)), ...collectNames(toks.slice(arrow + 1)));
    } else {
      const arrow = idx('<=');
      if (arrow < 0) {
        // concurrent procedure call: name [(args)]
        let k = 1;
        while (toks[k]?.text === '.' && toks[k + 1]?.kind === 'ident') k += 2;
        const validCall =
          toks[0].kind === 'ident' &&
          !RESERVED.has(toks[0].lower) &&
          (k === toks.length || (toks[k]?.text === '(' && toks[toks.length - 1].text === ')'));
        if (!validCall) {
          this.warn('parse-skipped', `unrecognized concurrent statement '${joinTokens(toks).slice(0, 60)}'; skipped`, first);
          return undefined;
        }
        form = 'call';
        reads.push(...collectNames(toks.slice(1)));
      } else {
        writes.push(...lhsNames(toks.slice(0, arrow)));
        const rhs = toks.slice(arrow + 1);
        if (idx('when', arrow + 1) >= 0) form = 'conditional';
        reads.push(...collectNames(rhs));
        // index expressions inside the target are reads, too
        if (toks[0].text !== '(') reads.push(...collectNames(toks.slice(1, arrow)));
      }
    }
    let text = joinTokens(toks);
    if (text.length > 160) text = text.slice(0, 157) + '...';
    return {
      kind: 'assign',
      label: label?.text,
      form,
      text,
      reads: dedupe(reads),
      writes: dedupe(writes),
      partialWrites: partial ? dedupe(writes) : [],
      loc: this.loc(label ?? first),
    };
  }

  // ------------------------------------------------------------ package / configuration

  private parsePackage(body: boolean): PackageUnit {
    const kw = this.expect('package');
    if (body) this.expect('body');
    const name = this.expectName();
    this.expect('is');
    const unit: PackageUnit = {
      unit: body ? 'package-body' : 'package',
      name: name.text,
      context: this.takeContext(),
      decls: emptyDecls(),
      loc: this.loc(kw),
    };
    // 2008 generic package
    if (this.is('generic') && this.is('(', 1)) {
      this.next();
      this.parseInterfaceList('generic');
      this.accept(';');
    }
    this.parseDeclRegion(unit.decls);
    if (this.is('begin')) {
      this.warn('parse-skipped', `unexpected 'begin' in package '${name.text}'`, this.peek());
      this.next();
      this.parseDeclRegion(unit.decls);
    }
    if (this.is('end')) this.skipToSemicolon();
    return unit;
  }

  /** at `for`: does a ':' come before use/for/end/';' (component configuration)? */
  private componentConfigAhead(): boolean {
    for (let k = 1; k < 256; k++) {
      const t = this.peek(k);
      if (t.kind === 'eof' || (t.kind === 'op' && t.text === ';')) return false;
      if (t.kind === 'ident' && (t.lower === 'use' || t.lower === 'for' || t.lower === 'end')) return false;
      if (t.kind === 'op' && t.text === ':') return true;
    }
    return false;
  }

  private parseConfiguration(): ConfigurationUnit {
    const kw = this.expect('configuration');
    const name = this.expectName();
    this.expect('of');
    const ent = this.expectName();
    this.expect('is');
    const unit: ConfigurationUnit = {
      unit: 'configuration',
      name: name.text,
      entity: ent.text,
      context: this.takeContext(),
      bindings: [],
      loc: this.loc(kw),
    };
    // walk the block configuration tree: for <block> ... end for;  /  for <labels> : <comp> use ...; [end for;]
    while (!this.eof()) {
      if (this.is('end')) {
        const closesFor = this.is('for', 1);
        this.skipToSemicolon();
        if (closesFor) continue;
        break; // end configuration
      }
      if (this.is('for')) {
        if (this.componentConfigAhead()) {
          const b = this.parseBindingSpec();
          if (b) unit.bindings.push(b);
        } else {
          this.next();
          this.collectUntil(new Set(['for', 'end', 'use', ';']));
        }
        continue;
      }
      if (this.is('use')) {
        this.skipToSemicolon();
        continue;
      }
      this.next();
    }
    this.warn(
      'configuration',
      `configuration '${name.text}' of '${ent.text}': component bindings are applied by name only; other configuration features are ignored`,
      kw,
    );
    return unit;
  }
}

// ---------------------------------------------------------------- helpers (exported for tests)

export function parseRange(toks: Token[]): RangeExpr | undefined {
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind === 'op' && t.text === '(') depth++;
    else if (t.kind === 'op' && t.text === ')') depth--;
    else if (depth === 0 && t.kind === 'ident' && (t.lower === 'downto' || t.lower === 'to')) {
      let left = toks.slice(0, k);
      if (left[0]?.lower === 'range') left = left.slice(1);
      return { left: joinTokens(left), right: joinTokens(toks.slice(k + 1)), dir: t.lower as 'downto' | 'to' };
    }
  }
  return undefined;
}

export function parseTypeRef(toks: Token[]): TypeRef {
  let i = 0;
  // 2008 resolution indication: (resolved) std_ulogic_vector / resolved std_ulogic
  if (toks[0]?.text === '(') {
    let d = 0;
    for (; i < toks.length; i++) {
      if (toks[i].text === '(') d++;
      else if (toks[i].text === ')' && --d === 0) {
        i++;
        break;
      }
    }
  }
  let base = '';
  for (; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'ident' && !RESERVED.has(t.lower)) {
      base = t.lower;
      if (toks[i + 1]?.text === '.') {
        i++;
        continue;
      }
      // `resolved std_logic`: resolution function name followed by type mark
      if (toks[i + 1]?.kind === 'ident' && !RESERVED.has(toks[i + 1].lower)) continue;
      i++;
      break;
    }
    if (t.text !== '.') break;
  }
  let range: RangeExpr | undefined;
  if (toks[i]?.text === '(') {
    let d = 0;
    const inner: Token[] = [];
    for (let k = i; k < toks.length; k++) {
      const t = toks[k];
      if (t.text === '(') {
        d++;
        if (d === 1) continue;
      } else if (t.text === ')') {
        d--;
        if (d === 0) break;
      } else if (t.text === ',' && d === 1) break;
      inner.push(t);
    }
    range = parseRange(inner);
  } else if (toks[i]?.lower === 'range') {
    range = parseRange(toks.slice(i + 1));
  }
  return { text: joinTokens(toks), base, range };
}

/** scan sequential statements (process body) for signal targets, read names and clocks */
export function scanSequential(
  body: Token[],
  locals: Set<string>,
): { reads: string[]; writes: string[]; partialWrites: string[]; clocks: string[] } {
  const reads: string[] = [];
  const writes: string[] = [];
  const fullWrites = new Set<string>();
  const clocks: string[] = [];
  const SEQ_KW = new Set([
    'if', 'elsif', 'else', 'case', 'when', 'while', 'for', 'loop', 'wait', 'return', 'report', 'assert',
    'null', 'exit', 'next', 'end', 'then', 'begin', 'severity',
  ]);
  let stmtStart = true;
  let depth = 0;
  for (let k = 0; k < body.length; k++) {
    const t = body[k];
    const prev = body[k - 1];
    if (t.kind === 'op') {
      if (t.text === '(') depth++;
      else if (t.text === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && (t.text === ';' || t.text === '=>')) stmtStart = true;
      continue;
    }
    if (t.kind !== 'ident') {
      stmtStart = false;
      continue;
    }
    if (t.lower === 'then' || t.lower === 'else' || t.lower === 'loop' || t.lower === 'begin') {
      stmtStart = true;
      continue;
    }
    // clocks
    if ((t.lower === 'rising_edge' || t.lower === 'falling_edge') && body[k + 1]?.text === '(' && body[k + 2]?.kind === 'ident') {
      const c = body[k + 2].lower;
      if (!clocks.includes(c)) clocks.push(c);
    }
    if (t.lower === 'event' && prev?.text === "'" && body[k - 2]?.kind === 'ident') {
      const c = body[k - 2].lower;
      if (!clocks.includes(c)) clocks.push(c);
    }
    if (stmtStart && depth === 0 && !RESERVED.has(t.lower) && !SEQ_KW.has(t.lower)) {
      // statement label `lbl :`
      if (body[k + 1]?.text === ':' ) {
        k++;
        continue;
      }
      // find end of target name
      let j = k + 1;
      let d = 0;
      for (; j < body.length; j++) {
        const x = body[j];
        if (x.text === '(') d++;
        else if (x.text === ')') d--;
        else if (d === 0 && x.text !== '.' && !(x.kind === 'ident' && body[j - 1]?.text === '.')) break;
      }
      if (body[j]?.text === '<=') {
        if (!locals.has(t.lower) && !writes.includes(t.lower)) writes.push(t.lower);
        if (j === k + 1) fullWrites.add(t.lower);
        // index expression names are reads
        for (const nm of collectNames(body.slice(k + 1, j))) if (!locals.has(nm)) reads.push(nm);
        k = j;
        stmtStart = false;
        continue;
      }
      stmtStart = false;
    } else if (t.kind === 'ident') {
      stmtStart = false;
    }
    if (RESERVED.has(t.lower)) continue;
    if (prev && (prev.text === "'" || prev.text === '.')) continue;
    if (locals.has(t.lower)) continue;
    if (CONVERSION_FUNCTIONS.has(t.lower) && body[k + 1]?.text === '(') continue;
    reads.push(t.lower);
  }
  return { reads: dedupe(reads), writes, partialWrites: writes.filter((w) => !fullWrites.has(w)), clocks };
}

function dedupe(xs: string[]): string[] {
  return [...new Set(xs)];
}

export type { TypeDecl };
