/**
 * Per-project view settings: layout rules, view toggles, block colours, manually moved blocks and
 * bundle states. Kept in localStorage and exported to / imported from `<project>.vhdviz.json`.
 * Nothing here ever touches the VHDL sources.
 */
import { DEFAULT_CLOCK_PATTERNS, DEFAULT_RESET_PATTERNS } from '../elaborate';
import { DEFAULT_CLOCK_SOURCE_PATTERNS, DEFAULT_INTERFACE_PREFIXES } from '../layout/rules';

export type GenericsMode = 'off' | 'changed' | 'all';
export type ColorMode = 'blocks' | 'domains';

export interface RuleSettings {
  /** regexes (case-insensitive) for clock port / net names */
  clockPatterns: string[];
  resetPatterns: string[];
  /** regexes for the entity / instance name of clock and reset generators */
  clockSources: string[];
  /** interface prefixes, `*` = any letters / digits */
  interfaces: string[];
}

export interface ViewSettings {
  showTree: boolean;
  showGlue: boolean;
  genericsMode: GenericsMode;
  /** clock / reset nets as net labels instead of wires */
  clockLabels: boolean;
  /** AXI / AXI-Stream interfaces collapsed into one bundle */
  bundles: boolean;
  /** background areas around blocks joined by an interface */
  regions: boolean;
  colorMode: ColorMode;
}

export interface ProjectSettings {
  rules: RuleSettings;
  view: ViewSettings;
  /** block fill colours by entity (lower-case name) and by instance (`levelPath/blockId`) */
  colors: { entity: Record<string, string>; instance: Record<string, string> };
  /** manually placed nodes: level path -> node id -> [x, y] */
  positions: Record<string, Record<string, [number, number]>>;
  /** bundles toggled away from the default: level path -> `${node}|${group}` */
  bundles: Record<string, string[]>;
}

export const FILE_FORMAT = 'vhdviz-project';
export const FILE_VERSION = 1;
export const FILE_SUFFIX = '.vhdviz.json';

export interface ProjectFile {
  format: typeof FILE_FORMAT;
  version: number;
  project: string;
  savedAt: string;
  settings: ProjectSettings;
}

export function defaultRules(): RuleSettings {
  return {
    clockPatterns: [...DEFAULT_CLOCK_PATTERNS],
    resetPatterns: [...DEFAULT_RESET_PATTERNS],
    clockSources: [...DEFAULT_CLOCK_SOURCE_PATTERNS],
    interfaces: [...DEFAULT_INTERFACE_PREFIXES],
  };
}

export function defaultSettings(): ProjectSettings {
  return {
    rules: defaultRules(),
    view: {
      showTree: true,
      showGlue: true,
      genericsMode: 'changed',
      clockLabels: true,
      bundles: true,
      regions: true,
      colorMode: 'blocks',
    },
    colors: { entity: {}, instance: {} },
    positions: {},
    bundles: {},
  };
}

/** block colour presets (light fills that keep dark text readable) */
export const PALETTE = ['#dbe4ff', '#d3f9d8', '#fff3bf', '#ffe8cc', '#ffdeeb', '#e5dbff', '#c5f6fa', '#e9ecef', '#ffc9c9', '#d8f5a2'];

/** clock domain colours (strong, for wires and block accents) */
export const DOMAIN_COLORS = ['#1c7ed6', '#e8590c', '#2f9e44', '#ae3ec9', '#f59f00', '#0c8599', '#d6336c', '#5c940d', '#4263eb', '#a61e4d'];

const COLOR_RE = /^#[0-9a-f]{6}$/i;
export const isColor = (s: unknown): s is string => typeof s === 'string' && COLOR_RE.test(s);

// ------------------------------------------------------------ validation

const strList = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined;

/**
 * Merge untrusted JSON into the defaults: unknown keys are dropped, wrong types fall back to the
 * default and are reported. Never throws.
 */
export function sanitizeSettings(raw: unknown, warn: (m: string) => void = () => {}): ProjectSettings {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') {
    if (raw !== undefined) warn('settings: not an object');
    return d;
  }
  const r = raw as Record<string, unknown>;
  const rules = (r.rules ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(d.rules) as (keyof RuleSettings)[]) {
    if (rules[k] === undefined) continue;
    const l = strList(rules[k]);
    if (l) d.rules[k] = l;
    else warn(`rules.${k}: expected a list of strings`);
  }
  const view = (r.view ?? {}) as Record<string, unknown>;
  for (const k of ['showTree', 'showGlue', 'clockLabels', 'bundles', 'regions'] as const) {
    if (view[k] === undefined) continue;
    if (typeof view[k] === 'boolean') d.view[k] = view[k] as boolean;
    else warn(`view.${k}: expected true / false`);
  }
  if (view.genericsMode !== undefined) {
    if (view.genericsMode === 'off' || view.genericsMode === 'changed' || view.genericsMode === 'all') d.view.genericsMode = view.genericsMode;
    else warn('view.genericsMode: expected off, changed or all');
  }
  if (view.colorMode !== undefined) {
    if (view.colorMode === 'blocks' || view.colorMode === 'domains') d.view.colorMode = view.colorMode;
    else warn('view.colorMode: expected blocks or domains');
  }
  const colors = (r.colors ?? {}) as Record<string, unknown>;
  for (const scope of ['entity', 'instance'] as const) {
    const m = colors[scope];
    if (m === undefined) continue;
    if (!m || typeof m !== 'object') {
      warn(`colors.${scope}: expected an object`);
      continue;
    }
    for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
      if (isColor(v)) d.colors[scope][k] = v.toLowerCase();
      else warn(`colors.${scope}.${k}: expected #rrggbb`);
    }
  }
  if (r.positions && typeof r.positions === 'object') {
    for (const [level, nodes] of Object.entries(r.positions as Record<string, unknown>)) {
      if (!nodes || typeof nodes !== 'object') continue;
      const out: Record<string, [number, number]> = {};
      for (const [id, p] of Object.entries(nodes as Record<string, unknown>)) {
        if (Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x)))
          out[id] = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
        else warn(`positions.${level}.${id}: expected [x, y]`);
      }
      if (Object.keys(out).length) d.positions[level] = out;
    }
  }
  if (r.bundles && typeof r.bundles === 'object') {
    for (const [level, l] of Object.entries(r.bundles as Record<string, unknown>)) {
      const s = strList(l);
      if (s?.length) d.bundles[level] = [...new Set(s)].sort();
    }
  }
  return d;
}

export function serializeProjectFile(project: string, s: ProjectSettings, now = new Date()): string {
  const file: ProjectFile = { format: FILE_FORMAT, version: FILE_VERSION, project, savedAt: now.toISOString(), settings: s };
  return JSON.stringify(file, null, 2) + '\n';
}

export interface ParsedProjectFile {
  settings: ProjectSettings;
  project?: string;
  savedAt?: number;
  warnings: string[];
}

/** read a `.vhdviz.json` text; throws with a readable message when it is not a project file at all */
export function parseProjectFile(text: string): ParsedProjectFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`not valid JSON: ${(e as Error).message}`);
  }
  if (!raw || typeof raw !== 'object' || (raw as ProjectFile).format !== FILE_FORMAT) throw new Error(`not a ${FILE_SUFFIX} project file`);
  const f = raw as Partial<ProjectFile>;
  const warnings: string[] = [];
  if (typeof f.version === 'number' && f.version > FILE_VERSION) warnings.push(`file version ${f.version} is newer than ${FILE_VERSION}; unknown parts are ignored`);
  const settings = sanitizeSettings(f.settings, (m) => warnings.push(m));
  const t = typeof f.savedAt === 'string' ? Date.parse(f.savedAt) : NaN;
  return { settings, project: typeof f.project === 'string' ? f.project : undefined, savedAt: Number.isNaN(t) ? undefined : t, warnings };
}

// ------------------------------------------------------------ localStorage

const KEY = (project: string) => `vhdviz:project:${project}`;

interface Stored {
  savedAt: number;
  settings: ProjectSettings;
}

export function loadLocal(project: string): { settings: ProjectSettings; savedAt: number } | undefined {
  try {
    const text = globalThis.localStorage?.getItem(KEY(project));
    if (!text) return undefined;
    const raw = JSON.parse(text) as Stored;
    return { settings: sanitizeSettings(raw.settings), savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0 };
  } catch {
    return undefined;
  }
}

export function saveLocal(project: string, settings: ProjectSettings, now = Date.now()): boolean {
  try {
    globalThis.localStorage?.setItem(KEY(project), JSON.stringify({ savedAt: now, settings } satisfies Stored));
    return true;
  } catch {
    return false; // quota or disabled storage: the project file still works
  }
}

export function clearLocal(project: string): void {
  try {
    globalThis.localStorage?.removeItem(KEY(project));
  } catch {
    /* ignore */
  }
}

/** pick the newer of the browser copy and a project file found next to the sources */
export function chooseSettings(
  local: { settings: ProjectSettings; savedAt: number } | undefined,
  file: ParsedProjectFile | undefined,
): { settings: ProjectSettings; from: 'default' | 'local' | 'file' } {
  if (file && (!local || (file.savedAt ?? 0) >= local.savedAt)) return { settings: file.settings, from: 'file' };
  if (local) return { settings: local.settings, from: 'local' };
  return { settings: defaultSettings(), from: 'default' };
}

/** instance colour key */
export const instanceKey = (levelPath: string, blockId: string) => `${levelPath}/${blockId}`;
export const entityKey = (entity: string) => entity.toLowerCase();
