/**
 * Elaboration: binds instances to entities across files, detects top candidates,
 * propagates generic values down the hierarchy and produces per-level views
 * (blocks, ports, nets, connections) for layout/render.
 */
import type {
  ArchitectureUnit,
  Association,
  BlockNode,
  BlockPort,
  ComponentDecl,
  ConcurrentStmt,
  ConnRole,
  Declarations,
  Design,
  Diagnostic,
  ElaborationOptions,
  EntityInfo,
  EntityUnit,
  Frame,
  GenerateStmt,
  GenericValue,
  HierarchyNode,
  InstanceStmt,
  InterfaceItem,
  LevelView,
  Net,
  PackageInfo,
  ParseResult,
  PortDir,
  SourceLoc,
  TypeRef,
  Value,
} from '../model/types';
import { formatValue } from '../parsers/vhdl/eval';
import { lex } from '../parsers/vhdl/lexer';
import { collectNames } from '../parsers/vhdl/expr';
import { bindingsFor, buildLibrary, key, pickArchitecture, walkInstances, type Library, type Located } from './library';
import { Scope, widthOf } from './scope';
import { analyzeLevel } from './analysis';

export const DEFAULT_CLOCK_PATTERNS = [
  '(^|_)a?clk(\\d+|_?p|_?n)?($|_)',
  '^clk_?in\\d*$',
  '(^|_)clock($|_)',
];
export const DEFAULT_RESET_PATTERNS = [
  '(^|_)a?rst(_?n|_?b)?($|_)',
  '(^|_)a?resetn?($|_)',
  '(^|_)reset_?n($|_)',
  '^n?rstn?$',
];
/** names that match a clock/reset pattern but are really enables/status flags */
const CLOCK_RESET_EXCLUDE = /_(en|ena|enable|cnt|count|counter|sel|lost|ok|locked|stopped|valid|done|req|ack|div_cnt)$/i;

export const BOUNDARY = '@boundary';

interface NodeCtx {
  entity?: Located<EntityUnit>;
  arch?: Located<ArchitectureUnit>;
  /** entity scope holding the node's generic values */
  scope: Scope;
  generics: GenericValue[];
}

interface ResolvedTarget {
  entity?: Located<EntityUnit>;
  arch?: Located<ArchitectureUnit>;
  component?: ComponentDecl;
  /** displayed entity / component name */
  name: string;
}

/** context of a statement while walking generate frames */
interface WalkCtx {
  scope: Scope;
  /** generate labels from the architecture down to the statement */
  labels: string[];
  frameId?: string;
  /** enclosing generate declarations, innermost first */
  decls: Declarations[];
  inactive: boolean;
  replication: number | string | undefined;
}

interface SymTab {
  names: Map<string, string>; // name -> net id
  parent?: SymTab;
}

function lookupNet(t: SymTab | undefined, name: string): string | undefined {
  while (t) {
    const v = t.names.get(name);
    if (v !== undefined) return v;
    t = t.parent;
  }
  return undefined;
}

const roleOf = (dir: PortDir): ConnRole =>
  dir === 'in' ? 'load' : dir === 'out' || dir === 'buffer' ? 'driver' : 'bidir';
const boundaryRoleOf = (dir: PortDir): ConnRole =>
  dir === 'in' ? 'driver' : dir === 'out' || dir === 'buffer' ? 'load' : 'bidir';

export class Elaborator {
  readonly lib: Library;
  private pkgScope = new Scope();
  private diags: Diagnostic[] = [];
  private diagKeys = new Set<string>();
  private nodes = new Map<string, NodeCtx>();
  private levels = new Map<string, LevelView>();
  private clockRe: RegExp[];
  private resetRe: RegExp[];
  private clockSets = new Map<string, Set<string>>();
  private maxDepth: number;
  hierarchy?: HierarchyNode;

  constructor(results: ParseResult[], private options: ElaborationOptions = {}) {
    this.lib = buildLibrary(results);
    this.clockRe = (options.clockPatterns ?? DEFAULT_CLOCK_PATTERNS).map((p) => new RegExp(p, 'i'));
    this.resetRe = (options.resetPatterns ?? DEFAULT_RESET_PATTERNS).map((p) => new RegExp(p, 'i'));
    this.maxDepth = options.maxDepth ?? 64;
    this.buildPackageScope();
  }

  // ------------------------------------------------------------ diagnostics

  private diag(d: Diagnostic): void {
    const k = `${d.code}|${d.loc?.file}:${d.loc?.line}:${d.loc?.col}|${d.message}`;
    if (this.diagKeys.has(k)) return;
    this.diagKeys.add(k);
    this.diags.push(d);
  }

  // ------------------------------------------------------------ packages

  private buildPackageScope(): void {
    const defined = new Map<string, boolean>(); // name -> has value text
    const add = (decls: Declarations) => {
      for (const o of decls.objects) {
        if (o.kind !== 'constant') continue;
        const k = key(o.name);
        const prev = defined.get(k);
        if (prev === undefined || (prev === false && o.value !== undefined)) {
          this.pkgScope.defineText(o.name, o.value);
          defined.set(k, o.value !== undefined);
        }
      }
      for (const t of decls.types) this.pkgScope.defineType(t);
    };
    for (const p of this.lib.packages.values()) if (p.decl) add(p.decl.unit.decls);
    for (const p of this.lib.packages.values()) if (p.body) add(p.body.unit.decls);
  }

  // ------------------------------------------------------------ design index / tops

  design(): Design {
    const entities: Record<string, EntityInfo> = {};
    for (const [k, { unit, file }] of this.lib.entities) {
      entities[k] = {
        key: k,
        name: unit.name,
        file,
        generics: unit.generics,
        ports: unit.ports,
        architectures: (this.lib.architectures.get(k) ?? []).map((a) => a.unit.name),
        comment: unit.comment,
        loc: unit.loc,
      };
    }
    for (const [k, archs] of this.lib.architectures) {
      if (!this.lib.entities.has(k))
        for (const a of archs)
          this.diag({
            severity: 'warning',
            code: 'entity-not-found',
            message: `architecture '${a.unit.name}' of '${a.unit.entity}': entity declaration not found`,
            loc: a.unit.loc,
          });
    }
    const packages: Record<string, PackageInfo> = {};
    for (const [k, p] of this.lib.packages) {
      const u = p.decl ?? p.body!;
      const constants: PackageInfo['constants'] = [];
      for (const part of [p.decl, p.body]) {
        if (!part) continue;
        for (const o of part.unit.decls.objects) {
          if (o.kind !== 'constant' || o.value === undefined) continue;
          constants.push({ name: o.name, text: o.value, value: this.pkgScope.lookup(o.name) });
        }
      }
      packages[k] = { key: k, name: u.unit.name, file: u.file, constants };
    }
    const tops = this.topCandidates();
    return { files: this.lib.files, entities, packages, tops, diagnostics: [...this.lib.diagnostics, ...this.diags] };
  }

  topCandidates(): string[] {
    const instantiated = new Set<string>();
    const hasChildren = new Set<string>();
    for (const [ek, archs] of this.lib.architectures) {
      for (const { unit: arch } of archs) {
        for (const inst of walkInstances(arch.body)) {
          const r = this.resolveTarget(inst, arch, [], false);
          const target = r.entity ? key(r.entity.unit.name) : key(r.name);
          if (target !== ek) instantiated.add(target);
          hasChildren.add(ek);
        }
      }
    }
    const isTb = (e: EntityUnit) => e.ports.length === 0 && /(^|_)(tb|test|bench|sim)|_tb$|tb_|testbench/i.test(e.name);
    const cands = [...this.lib.entities.entries()]
      .filter(([k]) => this.lib.architectures.has(k) && !instantiated.has(k))
      .map(([k, { unit }]) => ({ k, unit, score: (hasChildren.has(k) ? 2 : 0) + (isTb(unit) ? -4 : 0) + (unit.ports.length ? 1 : 0) }));
    cands.sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
    if (!cands.length && this.lib.entities.size) {
      this.diag({ severity: 'warning', code: 'no-top', message: 'no top-level entity candidate found (every entity is instantiated or has no architecture)' });
    }
    return cands.map((c) => c.k);
  }

  // ------------------------------------------------------------ hierarchy

  /** Build the instance tree from a top entity (default: best candidate). */
  buildHierarchy(top?: string): HierarchyNode | undefined {
    const topKey = top ? key(top) : this.options.top ? key(this.options.top) : this.topCandidates()[0];
    if (!topKey) return undefined;
    const entity = this.lib.entities.get(topKey);
    if (!entity) {
      this.diag({ severity: 'error', code: 'entity-not-found', message: `top entity '${top}' not found` });
      return undefined;
    }
    this.nodes.clear();
    this.levels.clear();
    const scope = new Scope(this.pkgScope);
    const generics: GenericValue[] = [];
    for (const g of entity.unit.generics) {
      if (g.special) continue;
      const value = scope.evaluate(g.default);
      scope.defineValue(g.name, value);
      generics.push({ name: g.name, text: g.default ?? '', value, isDefault: true, missing: g.default === undefined });
    }
    scope.addDecls(entity.unit.decls);
    const arch = this.archFor(entity);
    const path = entity.unit.name;
    this.nodes.set(path, { entity, arch, scope, generics });
    const root: HierarchyNode = {
      path,
      instLabel: entity.unit.name,
      entity: entity.unit.name,
      arch: arch?.unit.name,
      isBlackBox: false,
      generics,
      children: [],
      loc: entity.unit.loc,
    };
    this.buildChildren(root, [key(entity.unit.name)]);
    this.hierarchy = root;
    return root;
  }

  private archFor(entity: Located<EntityUnit>, name?: string): Located<ArchitectureUnit> | undefined {
    const k = key(entity.unit.name);
    const arch = pickArchitecture(this.lib, k, name);
    const all = this.lib.architectures.get(k) ?? [];
    if (!arch) {
      this.diag({
        severity: 'warning',
        code: 'architecture-not-found',
        message: name
          ? `architecture '${name}' of entity '${entity.unit.name}' not found`
          : `entity '${entity.unit.name}' has no architecture in the loaded files`,
        loc: entity.unit.loc,
      });
    } else if (!name && all.length > 1) {
      this.diag({
        severity: 'info',
        code: 'multiple-architectures',
        message: `entity '${entity.unit.name}' has ${all.length} architectures (${all.map((a) => a.unit.name).join(', ')}); using '${arch.unit.name}' (last analyzed)`,
        loc: arch.unit.loc,
      });
    }
    return arch;
  }

  private buildChildren(node: HierarchyNode, stack: string[]): void {
    const ctx = this.nodes.get(node.path)!;
    if (!ctx.arch) return;
    if (stack.length > this.maxDepth) {
      this.diag({
        severity: 'warning',
        code: 'recursion-limit',
        message: `hierarchy depth limit (${this.maxDepth}) reached at '${node.path}'`,
        loc: node.loc,
      });
      return;
    }
    const arch = ctx.arch.unit;
    const archScope = new Scope(ctx.scope);
    archScope.addDecls(arch.decls);
    this.walk(arch.body, this.rootWalkCtx(archScope), arch, {
      instance: (inst, w) => {
        const r = this.resolveTarget(inst, arch, w.decls, true);
        const { generics, scope } = this.instanceGenerics(inst, r, w.scope);
        const childPath = [node.path, ...w.labels, inst.label].join('/');
        const stub = isStub(r.arch?.unit);
        const isBlackBox = !r.entity || stub;
        const child: HierarchyNode = {
          path: childPath,
          instLabel: inst.label,
          entity: r.entity?.unit.name ?? r.name,
          arch: r.arch?.unit.name,
          isBlackBox,
          inactive: w.inactive || undefined,
          replication: w.replication,
          generics,
          children: [],
          loc: inst.loc,
        };
        node.children.push(child);
        if (r.entity && !stub) {
          this.nodes.set(childPath, { entity: r.entity, arch: r.arch, scope, generics });
          const ek = key(r.entity.unit.name);
          if (stack.filter((s) => s === ek).length >= 8) {
            this.diag({
              severity: 'warning',
              code: 'recursion-limit',
              message: `recursive instantiation of '${r.entity.unit.name}' stopped at '${childPath}'`,
              loc: inst.loc,
            });
          } else if (!w.inactive) this.buildChildren(child, [...stack, ek]);
        }
      },
    });
  }

  private rootWalkCtx(scope: Scope): WalkCtx {
    return { scope, labels: [], decls: [], inactive: false, replication: undefined };
  }

  /** Walk concurrent statements, entering generate frames with their own scopes. */
  private walk(
    stmts: ConcurrentStmt[],
    w: WalkCtx,
    arch: ArchitectureUnit,
    v: {
      instance?: (inst: InstanceStmt, w: WalkCtx) => void;
      glue?: (st: Extract<ConcurrentStmt, { kind: 'process' | 'assign' }>, w: WalkCtx) => void;
      frame?: (f: Frame, branchIndex: number, g: GenerateStmt, w: WalkCtx, inner: WalkCtx) => void;
    },
  ): void {
    for (const st of stmts) {
      if (st.kind === 'instance') v.instance?.(st, w);
      else if (st.kind === 'process' || st.kind === 'assign') v.glue?.(st, w);
      else if (st.kind === 'generate') {
        const active = this.activeBranches(st, w.scope);
        st.branches.forEach((br, i) => {
          const scope = new Scope(w.scope);
          let count: number | string | undefined;
          if (st.genKind === 'for') {
            if (st.loopVar) scope.defineUnknown(st.loopVar);
            const l = w.scope.evaluateInt(st.range?.left);
            const r = w.scope.evaluateInt(st.range?.right);
            count =
              l !== undefined && r !== undefined
                ? Math.max(0, st.range!.dir === 'to' ? r - l + 1 : l - r + 1)
                : st.header.replace(/^for\s+\S+\s+in\s+/i, '');
          }
          scope.addDecls(br.decls);
          const multi = st.genKind === 'if' || st.genKind === 'case';
          const frameSeg = multi && st.branches.length > 1 ? `${st.label}#${i}` : st.label;
          const frameId = [...w.labels, frameSeg].join('.');
          const inactive = w.inactive || active[i] === false;
          let replication = w.replication;
          if (count !== undefined) {
            if (typeof count === 'number' && (replication === undefined || typeof replication === 'number'))
              replication = (replication ?? 1) * count;
            else replication = `${replication !== undefined ? replication + ' x ' : ''}${count}`;
          }
          const inner: WalkCtx = {
            scope,
            labels: [...w.labels, st.label],
            frameId,
            decls: [br.decls, ...w.decls],
            inactive,
            replication,
          };
          const frame: Frame = {
            id: frameId,
            parentId: w.frameId,
            genKind: st.genKind,
            label: st.label,
            header: st.header,
            branch: multi ? (br.condition !== undefined ? br.condition : st.genKind === 'if' ? 'else' : undefined) : undefined,
            count,
            inactive: inactive || undefined,
            loc: br.loc,
          };
          v.frame?.(frame, i, st, w, inner);
          this.walk(br.body, inner, arch, v);
        });
      }
    }
  }

  /** evaluate if/case-generate branch activity: true/false when known, undefined when not */
  private activeBranches(g: GenerateStmt, scope: Scope): (boolean | undefined)[] {
    if (g.genKind === 'for' || g.genKind === 'block') return g.branches.map(() => true);
    const res: (boolean | undefined)[] = [];
    let decided = false;
    let unknown = false;
    const sel = g.genKind === 'case' ? scope.evaluate(g.selector) : undefined;
    for (const br of g.branches) {
      if (decided) {
        res.push(false);
        continue;
      }
      if (unknown) {
        res.push(undefined);
        continue;
      }
      let v: boolean | undefined;
      if (g.genKind === 'if') {
        v = br.condition === undefined ? true : (() => {
          const x = scope.evaluate(br.condition);
          return typeof x === 'boolean' ? x : undefined;
        })();
      } else {
        const cond = br.condition ?? '';
        if (/^others$/i.test(cond.trim())) v = true;
        else if (sel === undefined) v = undefined;
        else {
          const choices = cond.split('|').map((c) => scope.evaluate(c.trim()));
          v = choices.some((c) => c === undefined) ? (choices.some((c) => c === sel) ? true : undefined) : choices.includes(sel);
        }
      }
      res.push(v);
      if (v === true) decided = true;
      if (v === undefined) unknown = true;
    }
    return res;
  }

  // ------------------------------------------------------------ binding

  private findComponent(name: string, arch: ArchitectureUnit, frameDecls: Declarations[]): ComponentDecl | undefined {
    const k = key(name);
    for (const d of frameDecls) {
      const c = d.components.find((x) => key(x.name) === k);
      if (c) return c;
    }
    let c = arch.decls.components.find((x) => key(x.name) === k);
    if (c) return c;
    const ent = this.lib.entities.get(key(arch.entity));
    c = ent?.unit.decls.components.find((x) => key(x.name) === k);
    return c ?? this.lib.packageComponents.get(k);
  }

  private resolveTarget(inst: InstanceStmt, arch: ArchitectureUnit, frameDecls: Declarations[], report: boolean): ResolvedTarget {
    const t = inst.target;
    if (t.kind === 'entity') {
      const entity = this.lib.entities.get(key(t.name));
      if (!entity) {
        if (report)
          this.diag({
            severity: 'warning',
            code: 'entity-not-found',
            message: `instance '${inst.label}': entity '${t.lib ? t.lib + '.' : ''}${t.name}' not found in the loaded files; drawn as black box`,
            loc: inst.loc,
          });
        return { name: t.name };
      }
      return { entity, arch: report ? this.archFor(entity, t.arch) : pickArchitecture(this.lib, key(t.name), t.arch), name: entity.unit.name };
    }
    if (t.kind === 'configuration') {
      const cfg = this.lib.configurations.get(key(t.name));
      const entity = cfg ? this.lib.entities.get(key(cfg.unit.entity)) : undefined;
      if (!entity) {
        if (report)
          this.diag({
            severity: 'warning',
            code: 'entity-not-found',
            message: `instance '${inst.label}': configuration '${t.name}' (or its entity) not found; drawn as black box`,
            loc: inst.loc,
          });
        return { name: t.name };
      }
      return { entity, arch: report ? this.archFor(entity) : pickArchitecture(this.lib, key(entity.unit.name)), name: entity.unit.name };
    }
    // component instantiation
    const component = this.findComponent(t.name, arch, frameDecls);
    const lbl = key(inst.label);
    const binds = bindingsFor(this.lib, arch).filter((b) => key(b.component) === key(t.name));
    const bind =
      binds.find((b) => b.labels.includes(lbl)) ?? binds.find((b) => b.labels.includes('all') || b.labels.includes('others'));
    const entityName = bind?.entity || t.name;
    const entity = this.lib.entities.get(key(entityName));
    if (!entity) {
      if (report)
        this.diag({
          severity: 'info',
          code: 'entity-not-found',
          message: component
            ? `instance '${inst.label}': component '${t.name}' has no entity in the loaded files (IP / primitive / missing file); drawn as black box`
            : `instance '${inst.label}': neither entity nor component declaration found for '${t.name}'; drawn as black box with ports inferred from the port map`,
          loc: inst.loc,
        });
      return { component, name: component?.name ?? t.name };
    }
    if (component && report) this.checkComponent(component, entity.unit);
    return {
      entity,
      component,
      arch: report ? this.archFor(entity, bind?.arch) : pickArchitecture(this.lib, key(entity.unit.name), bind?.arch),
      name: entity.unit.name,
    };
  }

  private checkComponent(comp: ComponentDecl, ent: EntityUnit): void {
    const loc = comp.loc;
    const mismatch = (message: string, severity: Diagnostic['severity'] = 'warning') =>
      this.diag({ severity, code: 'component-mismatch', message: `component '${comp.name}' vs entity '${ent.name}': ${message}`, loc });
    const ePorts = new Map(ent.ports.map((p) => [key(p.name), p]));
    const cPorts = new Map(comp.ports.map((p) => [key(p.name), p]));
    for (const [k, cp] of cPorts) {
      const ep = ePorts.get(k);
      if (!ep) {
        mismatch(`port '${cp.name}' is not declared in the entity`, 'error');
        continue;
      }
      if (ep.dir !== cp.dir) mismatch(`port '${cp.name}' direction differs (component: ${cp.dir}, entity: ${ep.dir})`, 'error');
      if (normType(ep.type) !== normType(cp.type))
        mismatch(`port '${cp.name}' type differs (component: ${cp.type.text}, entity: ${ep.type.text})`);
    }
    for (const [k, ep] of ePorts) if (!cPorts.has(k)) mismatch(`entity port '${ep.name}' is missing in the component`);
    const eGen = new Set(ent.generics.map((g) => key(g.name)));
    for (const g of comp.generics) if (!eGen.has(key(g.name))) mismatch(`generic '${g.name}' is not declared in the entity`);
  }

  // ------------------------------------------------------------ generics

  private instanceGenerics(inst: InstanceStmt, r: ResolvedTarget, parentScope: Scope): { generics: GenericValue[]; scope: Scope } {
    // black boxes evaluate port widths in the declaring scope (component may use parent types/constants)
    const scope = new Scope(r.entity ? this.pkgScope : parentScope);
    const decls: InterfaceItem[] = (r.entity?.unit.generics ?? r.component?.generics ?? []).filter((g) => !g.special);
    const compDefaults = new Map((r.component?.generics ?? []).map((g) => [key(g.name), g.default]));
    const out: GenericValue[] = [];
    const used = new Set<Association>();
    decls.forEach((g, i) => {
      const k = key(g.name);
      let a = inst.genericMap.find((x) => x.formalBase === k);
      if (!a) {
        const pos = inst.genericMap.filter((x) => x.formal === undefined);
        a = pos[i];
      }
      if (a) {
        used.add(a);
        const value = parentScope.evaluate(a.actual.text);
        scope.defineValue(g.name, value);
        out.push({ name: g.name, text: a.actual.text, value, isDefault: false });
      } else {
        const def = compDefaults.has(k) && compDefaults.get(k) !== undefined ? compDefaults.get(k) : g.default;
        const value = scope.evaluate(def);
        scope.defineValue(g.name, value);
        out.push({ name: g.name, text: def ?? '', value, isDefault: true, missing: def === undefined || undefined });
      }
    });
    for (const a of inst.genericMap) {
      if (used.has(a)) continue;
      if (decls.length && a.formal) {
        this.diag({
          severity: 'warning',
          code: 'unknown-formal',
          message: `instance '${inst.label}': generic '${a.formal}' is not declared by '${r.name}'`,
          loc: a.loc,
        });
      } else if (!decls.length) {
        // undeclared black box: show what the instance passes
        const value = parentScope.evaluate(a.actual.text);
        out.push({ name: a.formal ?? `#${out.length}`, text: a.actual.text, value, isDefault: false });
        if (a.formal) scope.defineValue(a.formal, value);
      }
    }
    if (r.entity) scope.addDecls(r.entity.unit.decls);
    return { generics: out, scope };
  }

  // ------------------------------------------------------------ clocks

  private nameIsClock(name: string): boolean {
    return !CLOCK_RESET_EXCLUDE.test(name) && this.clockRe.some((r) => r.test(name));
  }
  private nameIsReset(name: string): boolean {
    return !CLOCK_RESET_EXCLUDE.test(name) && this.resetRe.some((r) => r.test(name));
  }

  /** names used as clocks (rising_edge etc.) anywhere in the entity's architectures */
  private entityClocks(ek: string): Set<string> {
    let s = this.clockSets.get(ek);
    if (s) return s;
    s = new Set();
    const visit = (stmts: ConcurrentStmt[]) => {
      for (const st of stmts) {
        if (st.kind === 'process') st.clocks.forEach((c) => s!.add(c));
        else if (st.kind === 'generate') st.branches.forEach((b) => visit(b.body));
      }
    };
    for (const a of this.lib.architectures.get(ek) ?? []) visit(a.unit.body);
    this.clockSets.set(ek, s);
    return s;
  }

  // ------------------------------------------------------------ level views

  /** Level view of a hierarchy node (undefined for black boxes / unknown paths). Requires buildHierarchy(). */
  level(path: string): LevelView | undefined {
    const cached = this.levels.get(path);
    if (cached) return cached;
    const ctx = this.nodes.get(path);
    if (!ctx || !ctx.entity) return undefined;
    const lv = this.buildLevel(path, ctx);
    this.levels.set(path, lv);
    return lv;
  }

  private buildLevel(path: string, ctx: NodeCtx): LevelView {
    const ent = ctx.entity!.unit;
    const arch = ctx.arch?.unit;
    const archScope = new Scope(ctx.scope);
    if (arch) archScope.addDecls(arch.decls);
    const lv: LevelView = {
      path,
      entity: ent.name,
      arch: arch?.name,
      generics: ctx.generics,
      ports: [],
      blocks: [],
      frames: [],
      nets: [],
    };
    const nets = new Map<string, Net>();
    const root: SymTab = { names: new Map() };
    const localClocks = this.entityClocks(key(ent.name));

    const addNet = (n: Net, tab: SymTab, alias?: string) => {
      nets.set(n.id, n);
      tab.names.set(alias ?? key(n.name), n.id);
    };
    // boundary ports
    for (const p of ent.ports) {
      const w = widthOf(p.type, archScope);
      const id = key(p.name);
      addNet(
        { id, name: p.name, kind: 'port', type: p.type.text, ...w, connections: [], comment: p.comment, loc: p.loc },
        root,
      );
      const bp: BlockPort = {
        name: p.name,
        dir: p.dir,
        type: p.type.text,
        ...w,
        default: p.default,
        comment: p.comment,
        actuals: [p.name],
        nets: [id],
        isClock: this.nameIsClock(p.name) || localClocks.has(id) || undefined,
        isReset: this.nameIsReset(p.name) || undefined,
        loc: p.loc,
      };
      lv.ports.push(bp);
      nets.get(id)!.connections.push({ block: BOUNDARY, port: p.name, role: boundaryRoleOf(p.dir), expr: p.name, partial: false });
    }
    const declareSignals = (decls: Declarations, tab: SymTab, scope: Scope, frameId?: string) => {
      for (const o of decls.objects) {
        if (o.kind !== 'signal') continue;
        const id = frameId ? `${frameId}.${key(o.name)}` : key(o.name);
        addNet(
          { id, name: o.name, kind: 'signal', type: o.type?.text ?? '', ...widthOf(o.type, scope), frameId, connections: [], comment: o.comment, loc: o.loc },
          tab,
        );
      }
      for (const o of decls.objects) {
        if (o.kind !== 'alias' || !o.value) continue;
        const base = collectNames(lex(o.value).tokens.filter((t) => t.kind !== 'eof'))[0];
        const target = base ? lookupNet(tab, base) : undefined;
        if (target) tab.names.set(key(o.name), target);
      }
    };
    if (arch) declareSignals(arch.decls, root, archScope);

    const tabs = new Map<string | undefined, SymTab>([[undefined, root]]);
    const connect = (
      tab: SymTab,
      names: string[],
      block: string,
      port: string,
      role: ConnRole,
      expr: string,
      partial: boolean,
    ): string[] => {
      const ids: string[] = [];
      for (const n of names) {
        const id = lookupNet(tab, n);
        if (!id || ids.includes(id)) continue;
        ids.push(id);
        nets.get(id)!.connections.push({ block, port, role, expr, partial });
      }
      return ids;
    };

    if (arch) {
      this.walk(arch.body, this.rootWalkCtx(archScope), arch, {
        frame: (f, _i, _g, outer, inner) => {
          lv.frames.push(f);
          const tab: SymTab = { names: new Map(), parent: tabs.get(outer.frameId) };
          tabs.set(f.id, tab);
          declareSignals(inner.decls[0], tab, inner.scope, f.id);
        },
        instance: (inst, w) => {
          const tab = tabs.get(w.frameId)!;
          const r = this.resolveTarget(inst, arch, w.decls, false);
          const { generics, scope } = this.instanceGenerics(inst, r, w.scope);
          const blockId = [...w.labels, inst.label].join('.');
          const childPath = [path, ...w.labels, inst.label].join('/');
          const decls: InterfaceItem[] = r.entity?.unit.ports ?? r.component?.ports ?? [];
          const inferred = !r.entity && !r.component;
          const childClocks = r.entity ? this.entityClocks(key(r.entity.unit.name)) : new Set<string>();
          const mkPort = (p: InterfaceItem): BlockPort => ({
            name: p.name,
            dir: p.dir,
            type: p.type.text,
            ...widthOf(p.type, scope),
            default: p.default,
            comment: p.comment,
            actuals: [],
            nets: [],
            isClock: this.nameIsClock(p.name) || childClocks.has(key(p.name)) || undefined,
            isReset: this.nameIsReset(p.name) || undefined,
            loc: p.loc,
          });
          const ports = decls.map(mkPort);
          const kinds: string[][] = ports.map(() => []);
          let posIdx = 0;
          for (const a of inst.portMap) {
            let idx: number;
            if (a.formal !== undefined) {
              idx = ports.findIndex((p) => key(p.name) === a.formalBase);
              if (idx < 0) {
                if (inferred) {
                  ports.push(mkPort({ name: a.formalBase ?? a.formal, kind: 'port', dir: 'inout', type: { text: '', base: '' }, loc: a.loc }));
                  kinds.push([]);
                  idx = ports.length - 1;
                } else {
                  this.diag({
                    severity: 'error',
                    code: 'unknown-formal',
                    message: `instance '${inst.label}': port '${a.formal}' is not declared by '${r.name}'`,
                    loc: a.loc,
                  });
                  continue;
                }
              }
            } else {
              idx = posIdx++;
              if (idx >= ports.length) {
                if (inferred) {
                  ports.push(mkPort({ name: `p${idx}`, kind: 'port', dir: 'inout', type: { text: '', base: '' }, loc: a.loc }));
                  kinds.push([]);
                } else {
                  this.diag({
                    severity: 'error',
                    code: 'positional-overflow',
                    message: `instance '${inst.label}': more positional port associations than ports of '${r.name}'`,
                    loc: a.loc,
                  });
                  continue;
                }
              }
            }
            const port = ports[idx];
            port.actuals.push(a.actual.text);
            kinds[idx].push(a.actual.kind);
            if (a.actual.kind === 'open') continue;
            const partial = !!a.formalPartial || a.actual.kind !== 'signal';
            const ids = connect(tab, a.actual.names, blockId, port.name, roleOf(port.dir), a.actual.text, partial);
            for (const id of ids) if (!port.nets.includes(id)) port.nets.push(id);
          }
          ports.forEach((p, i) => {
            if (p.nets.length) return;
            if (!p.actuals.length) p.tie = { kind: 'unconnected', text: p.default ?? 'unconnected' };
            else if (kinds[i].every((k) => k === 'open')) p.tie = { kind: 'open', text: 'open' };
            else p.tie = { kind: 'constant', text: p.actuals.filter((x) => x !== 'open').join(', ') };
          });
          const block: BlockNode = {
            id: blockId,
            kind: 'instance',
            label: inst.label,
            entity: r.entity?.unit.name ?? r.name,
            arch: r.arch?.unit.name,
            isBlackBox: !r.entity || isStub(r.arch?.unit),
            hasChildren: !!r.entity && !!r.arch && this.nodes.has(childPath),
            childPath: this.nodes.has(childPath) ? childPath : undefined,
            frameId: w.frameId,
            generics,
            ports,
            loc: inst.loc,
          };
          lv.blocks.push(block);
        },
        glue: (st, w) => {
          const tab = tabs.get(w.frameId)!;
          const base = st.label ?? `${st.kind}_L${st.loc.line}`;
          const blockId = `glue:${[...w.labels, base].join('.')}`;
          const ports: BlockPort[] = [];
          const mk = (netId: string, dir: PortDir): BlockPort => {
            const n = nets.get(netId)!;
            return {
              name: n.name,
              dir,
              type: n.type,
              isBus: n.isBus,
              width: n.width,
              widthLabel: n.widthLabel,
              actuals: [n.name],
              nets: [netId],
            };
          };
          const written = new Set<string>();
          for (const wname of st.writes) {
            const ids = connect(tab, [wname], blockId, wname, 'driver', wname, st.partialWrites.includes(wname));
            for (const id of ids) {
              if (written.has(id)) continue;
              written.add(id);
              const p = mk(id, 'out');
              p.name = nets.get(id)!.name;
              ports.push(p);
            }
          }
          // fix connection port names to the declared spelling
          for (const id of written) {
            const n = nets.get(id)!;
            for (const c of n.connections) if (c.block === blockId) c.port = n.name;
          }
          for (const rname of st.reads) {
            const id = lookupNet(tab, rname);
            if (!id || written.has(id) || ports.some((p) => p.nets[0] === id)) continue;
            const n = nets.get(id)!;
            n.connections.push({ block: blockId, port: n.name, role: 'load', expr: n.name, partial: false });
            ports.push(mk(id, 'in'));
          }
          const clocks = st.kind === 'process' ? st.clocks.map((c) => lookupNet(tab, c)).filter((x): x is string => !!x) : [];
          for (const p of ports) if (clocks.includes(p.nets[0])) p.isClock = true;
          lv.blocks.push({
            id: blockId,
            kind: 'glue',
            label: st.label ?? '',
            entity: st.kind,
            isBlackBox: false,
            hasChildren: false,
            frameId: w.frameId,
            generics: [],
            ports,
            text: st.kind === 'assign' ? st.text : `process (${st.sensitivity.join(', ') || (st.reads.length ? '...' : '')})`,
            clocks: clocks.map((c) => nets.get(c)!.name),
            loc: st.loc,
          });
        },
      });
    }

    // clock / reset classification of nets
    const blockById = new Map(lv.blocks.map((b) => [b.id, b]));
    const clockUses = new Set<string>();
    for (const b of lv.blocks) if (b.kind === 'glue') for (const p of b.ports) if (p.isClock) clockUses.add(p.nets[0]);
    for (const n of nets.values()) {
      let isClock = this.nameIsClock(n.name) || clockUses.has(n.id);
      let isReset = this.nameIsReset(n.name);
      for (const c of n.connections) {
        if (c.partial) continue;
        const port =
          c.block === BOUNDARY ? lv.ports.find((p) => p.name === c.port) : blockById.get(c.block)?.ports.find((p) => p.name === c.port);
        if (port?.isClock) isClock = true;
        if (port?.isReset) isReset = true;
      }
      if (isClock) n.isClock = true;
      if (isReset && !isClock) n.isReset = true;
    }
    lv.nets = [...nets.values()];
    return lv;
  }

  // ------------------------------------------------------------ whole-design run

  /** Elaborate everything: hierarchy from the top, every reachable level, analysis diagnostics. */
  run(top?: string): ElaborationResult {
    const hierarchy = this.buildHierarchy(top);
    const levels: Record<string, LevelView> = {};
    const analyzed = new Set<string>();
    const visit = (n: HierarchyNode) => {
      const lv = this.level(n.path);
      if (lv) {
        levels[n.path] = lv;
        // analyze each entity/architecture/generic-set once
        const sig = `${key(lv.entity)}(${lv.arch ?? ''})${lv.generics.map((g) => formatValueSafe(g.value)).join(',')}`;
        if (!analyzed.has(sig) && !n.inactive) {
          analyzed.add(sig);
          for (const d of analyzeLevel(lv)) this.diag(d);
        }
      }
      n.children.forEach(visit);
    };
    if (hierarchy) visit(hierarchy);
    const design = this.design();
    return { design, hierarchy, levels };
  }
}

export interface ElaborationResult {
  design: Design;
  hierarchy?: HierarchyNode;
  levels: Record<string, LevelView>;
}

function formatValueSafe(v: Value | undefined): string {
  return v === undefined ? '?' : formatValue(v);
}

function normType(t: TypeRef): string {
  return t.text.toLowerCase().replace(/\s+/g, '');
}

/**
 * A synthesis stub (an IP core's `*_stub.vhdl`): marked with a `syn_black_box` / `black_box` attribute, or
 * an empty architecture named `stub`. Only its ports are real, so it is drawn as a black box.
 */
export function isStub(arch: ArchitectureUnit | undefined): boolean {
  return !!arch && (!!arch.decls.blackBox || (arch.body.length === 0 && arch.name.toLowerCase() === 'stub'));
}

export function elaborate(results: ParseResult[], options: ElaborationOptions = {}): ElaborationResult {
  return new Elaborator(results, options).run(options.top);
}

export type { SourceLoc };
