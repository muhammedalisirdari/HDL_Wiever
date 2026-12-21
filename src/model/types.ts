/**
 * Language-independent intermediate model.
 *
 * Two layers live here:
 *  1. "Source" model (ParseResult / DesignUnit / ...): what a language parser
 *     (VHDL today, Verilog later) extracts from one file. No cross-file resolution.
 *  2. "Elaborated" model (Design / HierarchyNode / LevelView / Net ...): produced by
 *     src/elaborate from all ParseResults. Layout and render only consume this layer.
 *
 * Everything is plain JSON-serializable data (no Map/Set/class instances) so it can
 * cross Web Worker boundaries and be written by the CLI unchanged.
 * Identifier keys are lower-cased (VHDL is case-insensitive); display names keep
 * the original spelling.
 */

// ---------------------------------------------------------------- common

export interface SourceLoc {
  file: string;
  line: number; // 1-based
  col: number; // 1-based
}

export type Severity = 'error' | 'warning' | 'info';

export type DiagnosticCode =
  | 'parse-error'
  | 'parse-skipped'
  | 'configuration'
  | 'duplicate-unit'
  | 'entity-not-found'
  | 'architecture-not-found'
  | 'multiple-architectures'
  | 'component-mismatch'
  | 'unknown-formal'
  | 'positional-overflow'
  | 'open-input'
  | 'unconnected-input'
  | 'undriven-signal'
  | 'multiple-drivers'
  | 'unused-signal'
  | 'recursion-limit'
  | 'no-top';

/** where a problem shows in the diagram: a level, and in it a block, a port of it, or a net */
export interface DiagnosticTarget {
  /** hierarchy path of the level */
  path: string;
  /** block id, or `@boundary` for the level's own ports */
  block?: string;
  port?: string;
  /** net id */
  net?: string;
}

export interface Diagnostic {
  severity: Severity;
  code: DiagnosticCode;
  message: string;
  loc?: SourceLoc;
  target?: DiagnosticTarget;
}

export type PortDir = 'in' | 'out' | 'inout' | 'buffer' | 'linkage';

/** `left downto right` / `left to right`, as source text (+ evaluated values when known). */
export interface RangeExpr {
  left: string;
  right: string;
  dir: 'downto' | 'to';
}

export interface TypeRef {
  /** Full subtype indication as written, whitespace-normalized. */
  text: string;
  /** Type mark (last segment of a selected name), lower-case. e.g. `std_logic_vector`. */
  base: string;
  /** First index constraint, when present. */
  range?: RangeExpr;
}

// ---------------------------------------------------------------- source model

export interface ContextClause {
  libraries: string[];
  /** use clauses, lower-case, e.g. `ieee.numeric_std.all`, `work.soc_pkg.all`. */
  uses: string[];
}

export interface InterfaceItem {
  name: string;
  kind: 'generic' | 'port';
  /** for ports; generics are always `in`. */
  dir: PortDir;
  type: TypeRef;
  /** default / initial value expression text */
  default?: string;
  /** VHDL-2008 generic type / subprogram / package: not a value generic. */
  special?: 'type' | 'function' | 'procedure' | 'package';
  comment?: string;
  loc: SourceLoc;
}

export interface ObjectDecl {
  name: string;
  kind: 'signal' | 'constant' | 'variable' | 'alias';
  type?: TypeRef;
  /** init value (signal/constant) or aliased name (alias) */
  value?: string;
  comment?: string;
  loc: SourceLoc;
}

export interface TypeDecl {
  name: string;
  kind: 'subtype' | 'array' | 'record' | 'enum' | 'range' | 'other';
  /** subtype: the indication; array: element type */
  type?: TypeRef;
  /** array index range */
  range?: RangeExpr;
  fields?: { name: string; type: TypeRef }[];
  literals?: string[];
  text: string;
  loc: SourceLoc;
}

export interface ComponentDecl {
  name: string;
  generics: InterfaceItem[];
  ports: InterfaceItem[];
  loc: SourceLoc;
}

/** Binding from a configuration specification / declaration. */
export interface BindingSpec {
  /** instance labels, or ['all'] / ['others'] */
  labels: string[];
  component: string;
  entity: string;
  lib?: string;
  arch?: string;
  loc: SourceLoc;
}

export interface Declarations {
  objects: ObjectDecl[];
  types: TypeDecl[];
  components: ComponentDecl[];
  bindings: BindingSpec[];
  /** a `syn_black_box` / `black_box` attribute marks the architecture as a synthesis stub */
  blackBox?: boolean;
}

export type ActualKind =
  | 'signal'
  | 'slice'
  | 'index'
  | 'field'
  | 'conversion'
  | 'constant'
  | 'open'
  | 'expr';

export interface ActualExpr {
  /** whitespace-normalized source text */
  text: string;
  kind: ActualKind;
  /**
   * Candidate base object names (lower-case) referenced by the expression, in order.
   * The parser cannot know which are signals; elaboration filters by scope.
   */
  names: string[];
}

export interface Association {
  /** formal designator text (e.g. `data` or `data(3 downto 0)`); undefined = positional */
  formal?: string;
  /** base formal name, lower-case */
  formalBase?: string;
  /** true when the formal is a slice/element (partial association) */
  formalPartial?: boolean;
  actual: ActualExpr;
  loc: SourceLoc;
}

export interface InstanceStmt {
  kind: 'instance';
  label: string;
  target: {
    kind: 'component' | 'entity' | 'configuration';
    lib?: string;
    name: string;
    arch?: string;
  };
  genericMap: Association[];
  portMap: Association[];
  loc: SourceLoc;
}

export interface GenerateBranch {
  /** alternative label (VHDL-2008) */
  label?: string;
  /** if/elsif condition, or case choice text; undefined for `else` / for-generate */
  condition?: string;
  decls: Declarations;
  body: ConcurrentStmt[];
  loc: SourceLoc;
}

export interface GenerateStmt {
  kind: 'generate';
  genKind: 'for' | 'if' | 'case' | 'block';
  label: string;
  /** header text, e.g. `for i in 0 to N-1`, `if USE_FIFO`, `case MODE` */
  header: string;
  loopVar?: string;
  range?: RangeExpr;
  /** case-generate selector expression */
  selector?: string;
  branches: GenerateBranch[];
  loc: SourceLoc;
}

export interface ProcessStmt {
  kind: 'process';
  label?: string;
  sensitivity: string[];
  /** lower-case candidate names read / written (unfiltered) */
  reads: string[];
  writes: string[];
  /** written names whose every assignment targets only a slice/element/field */
  partialWrites: string[];
  /** names used in rising_edge/falling_edge/'event */
  clocks: string[];
  loc: SourceLoc;
  endLine: number;
}

export interface AssignStmt {
  kind: 'assign';
  label?: string;
  /** `selected`: with..select; `conditional`: when..else; `simple`; `call`: concurrent procedure call */
  form: 'simple' | 'conditional' | 'selected' | 'call';
  text: string;
  reads: string[];
  writes: string[];
  partialWrites: string[];
  loc: SourceLoc;
}

export type ConcurrentStmt = InstanceStmt | GenerateStmt | ProcessStmt | AssignStmt;

export interface EntityUnit {
  unit: 'entity';
  name: string;
  context: ContextClause;
  generics: InterfaceItem[];
  ports: InterfaceItem[];
  decls: Declarations;
  comment?: string;
  loc: SourceLoc;
}

export interface ArchitectureUnit {
  unit: 'architecture';
  name: string;
  entity: string;
  context: ContextClause;
  decls: Declarations;
  body: ConcurrentStmt[];
  loc: SourceLoc;
  endLine: number;
}

export interface PackageUnit {
  unit: 'package' | 'package-body';
  name: string;
  context: ContextClause;
  decls: Declarations;
  loc: SourceLoc;
}

export interface ConfigurationUnit {
  unit: 'configuration';
  name: string;
  entity: string;
  context: ContextClause;
  bindings: BindingSpec[];
  loc: SourceLoc;
}

export type DesignUnit = EntityUnit | ArchitectureUnit | PackageUnit | ConfigurationUnit;

export interface ParseResult {
  file: string;
  language: 'vhdl';
  units: DesignUnit[];
  diagnostics: Diagnostic[];
}

// ---------------------------------------------------------------- elaborated model

export type Value = number | boolean | string;

export interface EntityInfo {
  key: string; // lower-case name
  name: string;
  file: string;
  generics: InterfaceItem[];
  ports: InterfaceItem[];
  architectures: string[];
  comment?: string;
  loc: SourceLoc;
}

export interface GenericValue {
  name: string;
  /** shown text: actual expression from the generic map, or default */
  text: string;
  /** evaluated value when computable */
  value?: Value;
  isDefault: boolean;
  /** no actual and no default */
  missing?: boolean;
}

export interface HierarchyNode {
  /** instance path from the top: `top_soc/u_stream/g_taps/u_tap` (top node path = top entity name) */
  path: string;
  instLabel: string;
  entity: string;
  arch?: string;
  isBlackBox: boolean;
  /** inside a generate branch that evaluates false */
  inactive?: boolean;
  /** enclosing for-generate replication count (product), when known */
  replication?: number | string;
  generics: GenericValue[];
  children: HierarchyNode[];
  loc?: SourceLoc;
}

export type TieKind = 'open' | 'constant' | 'unconnected';

export interface BlockPort {
  name: string;
  dir: PortDir;
  type: string;
  /** resolved vector width label, e.g. `[31:0]` or `[DATA_W-1:0]` */
  widthLabel?: string;
  width?: number;
  /** drawn as a bus (vector, record, integer, array...) */
  isBus: boolean;
  default?: string;
  comment?: string;
  /** actual expression text(s) as written in the port map */
  actuals: string[];
  /** net ids this port connects to */
  nets: string[];
  tie?: { kind: TieKind; text: string };
  isClock?: boolean;
  isReset?: boolean;
  loc?: SourceLoc;
}

export interface BlockNode {
  /** unique within the level: `u_regs`, `g_taps.u_tap`, `glue:p_led` */
  id: string;
  kind: 'instance' | 'glue';
  label: string;
  /** entity / component name for instances; `process` / `assign` for glue */
  entity: string;
  arch?: string;
  isBlackBox: boolean;
  /** instance has a viewable child level */
  hasChildren: boolean;
  /** hierarchy path of the child level (instances only) */
  childPath?: string;
  frameId?: string;
  generics: GenericValue[];
  ports: BlockPort[];
  /** glue: source text summary */
  text?: string;
  /** clock names used (glue processes: rising_edge args) */
  clocks?: string[];
  loc?: SourceLoc;
}

export interface Frame {
  id: string;
  parentId?: string;
  genKind: GenerateStmt['genKind'];
  label: string;
  header: string;
  /** branch condition / alternative, for if/case generate branches */
  branch?: string;
  /** for-generate iteration count */
  count?: number | string;
  inactive?: boolean;
  loc: SourceLoc;
}

export type ConnRole = 'driver' | 'load' | 'bidir';

export interface Connection {
  /** block id, or `@boundary` for the level's own entity ports */
  block: string;
  port: string;
  role: ConnRole;
  /** the expression as written (label) */
  expr: string;
  /** connection covers only part of the net (slice / index / field / expression) */
  partial: boolean;
}

export interface Net {
  /** unique within the level */
  id: string;
  name: string;
  kind: 'port' | 'signal' | 'alias';
  type: string;
  widthLabel?: string;
  width?: number;
  isBus: boolean;
  isClock?: boolean;
  isReset?: boolean;
  frameId?: string;
  connections: Connection[];
  comment?: string;
  loc?: SourceLoc;
}

export interface LevelView {
  path: string;
  entity: string;
  arch?: string;
  generics: GenericValue[];
  /** the level's own entity ports (drawn on the diagram border) */
  ports: BlockPort[];
  blocks: BlockNode[];
  frames: Frame[];
  nets: Net[];
}

export interface PackageInfo {
  key: string;
  name: string;
  file: string;
  constants: { name: string; text: string; value?: Value }[];
}

export interface Design {
  files: string[];
  entities: Record<string, EntityInfo>;
  packages: Record<string, PackageInfo>;
  /** top candidates, best first */
  tops: string[];
  diagnostics: Diagnostic[];
}

export interface ElaborationOptions {
  top?: string;
  clockPatterns?: string[];
  resetPatterns?: string[];
  maxDepth?: number;
}
