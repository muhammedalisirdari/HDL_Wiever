/** Cross-file index of design units. */
import type {
  ArchitectureUnit,
  BindingSpec,
  ComponentDecl,
  ConcurrentStmt,
  ConfigurationUnit,
  Diagnostic,
  EntityUnit,
  PackageUnit,
  ParseResult,
} from '../model/types';

export interface Located<T> {
  unit: T;
  file: string;
}

export interface Library {
  files: string[];
  entities: Map<string, Located<EntityUnit>>;
  /** by entity key, in analysis (file) order */
  architectures: Map<string, Located<ArchitectureUnit>[]>;
  packages: Map<string, { decl?: Located<PackageUnit>; body?: Located<PackageUnit> }>;
  configurations: Map<string, Located<ConfigurationUnit>>;
  /** component declarations found in packages, by component key */
  packageComponents: Map<string, ComponentDecl>;
  diagnostics: Diagnostic[];
}

export const key = (s: string) => (s.startsWith('\\') ? s : s.toLowerCase());

export function buildLibrary(results: ParseResult[]): Library {
  const lib: Library = {
    files: results.map((r) => r.file),
    entities: new Map(),
    architectures: new Map(),
    packages: new Map(),
    configurations: new Map(),
    packageComponents: new Map(),
    diagnostics: [],
  };
  for (const r of results) {
    lib.diagnostics.push(...r.diagnostics);
    for (const u of r.units) {
      switch (u.unit) {
        case 'entity': {
          const k = key(u.name);
          const prev = lib.entities.get(k);
          if (prev) {
            lib.diagnostics.push({
              severity: 'warning',
              code: 'duplicate-unit',
              message: `entity '${u.name}' is declared again (first in ${prev.file}:${prev.unit.loc.line}); the first declaration is used`,
              loc: u.loc,
            });
          } else lib.entities.set(k, { unit: u, file: r.file });
          break;
        }
        case 'architecture': {
          const k = key(u.entity);
          const list = lib.architectures.get(k) ?? [];
          list.push({ unit: u, file: r.file });
          lib.architectures.set(k, list);
          break;
        }
        case 'package':
        case 'package-body': {
          const k = key(u.name);
          const e = lib.packages.get(k) ?? {};
          if (u.unit === 'package') {
            if (e.decl) {
              lib.diagnostics.push({
                severity: 'warning',
                code: 'duplicate-unit',
                message: `package '${u.name}' is declared again (first in ${e.decl.file}); the first declaration is used`,
                loc: u.loc,
              });
            } else e.decl = { unit: u, file: r.file };
            for (const c of u.decls.components) if (!lib.packageComponents.has(key(c.name))) lib.packageComponents.set(key(c.name), c);
          } else e.body = { unit: u, file: r.file };
          lib.packages.set(k, e);
          break;
        }
        case 'configuration':
          lib.configurations.set(key(u.name), { unit: u, file: r.file });
          break;
      }
    }
  }
  return lib;
}

/** Choose the architecture for an entity: explicit name, else the last analyzed one (VHDL default binding rule). */
export function pickArchitecture(lib: Library, entityKey: string, name?: string): Located<ArchitectureUnit> | undefined {
  const list = lib.architectures.get(entityKey);
  if (!list || !list.length) return undefined;
  if (name) return list.find((a) => key(a.unit.name) === key(name));
  return list[list.length - 1];
}

/** All instance statements of a statement list (recursing into generate branches). */
export function* walkInstances(stmts: ConcurrentStmt[]): Generator<import('../model/types').InstanceStmt> {
  for (const s of stmts) {
    if (s.kind === 'instance') yield s;
    else if (s.kind === 'generate') for (const b of s.branches) yield* walkInstances(b.body);
  }
}

/** All binding specifications that can apply to instances of an architecture. */
export function bindingsFor(lib: Library, arch: ArchitectureUnit): BindingSpec[] {
  const out = [...arch.decls.bindings];
  for (const { unit } of lib.configurations.values()) {
    if (key(unit.entity) === key(arch.entity)) out.push(...unit.bindings);
  }
  return out;
}
