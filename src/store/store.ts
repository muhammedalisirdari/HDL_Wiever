/** Application state (zustand). Diagram geometry lives here; viewport (pan/zoom) lives in render/viewport. */
import { create } from 'zustand';
import type { DiagnosticTarget, ElaborationOptions, LevelView, SourceLoc } from '../model/types';
import { BOUNDARY } from '../elaborate';
import type { DiagramLayout, LayoutOptions } from '../layout/types';
import { layoutLevel } from '../layout/layoutClient';
import { canvasMeasure, type Measure } from '../layout/geometry';
import { applyManual, clampPos } from '../layout/manual';
import { bundleToggleKey } from '../layout/buildElkGraph';
import { compilePatterns } from '../layout/rules';
import { buildProject, withOptions, withTop, type Project } from '../project/load';
import type { SourceFile } from '../frontends';
import {
  chooseSettings,
  defaultSettings,
  entityKey,
  instanceKey,
  loadLocal,
  parseProjectFile,
  saveLocal,
  serializeProjectFile,
  FILE_SUFFIX,
  type GenericsMode,
  type ProjectSettings,
  type RuleSettings,
  type ViewSettings,
} from '../settings/settings';
import { followInto, followUp, hierarchyIndex, type FocusTarget, type NetTarget } from './navigation';

export const HL_COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d'];

export interface Highlight {
  net: string;
  color: string;
  /** bumps on every (re)activation; its parity restarts the blink animation of this net only */
  seq: number;
}

export type { GenericsMode };

/** node id used for the level's own pins in bundle toggles */
export const PINS_NODE = '@pins';

interface State {
  project?: Project;
  levelPath?: string;
  /** previously shown levels, for Back */
  history: string[];
  /** block (instance) shown in the details panel */
  selectedBlock?: string;
  /** port to bring into view once the next layout of `path` is shown */
  pendingFocus?: { path: string } & FocusTarget;
  /** file shown in the source panel, and the line to mark */
  source?: { file: string; line?: number; seq: number };
  showProblems: boolean;
  showSearch: boolean;
  /** rules, view toggles, colours, manual positions (persisted per project) */
  settings: ProjectSettings;
  /** where the settings came from when the project was loaded */
  settingsFrom: 'default' | 'local' | 'file';
  /** localStorage key of the project */
  storageKey?: string;
  /** ELK layout of the level; `layout` is it with the manually moved nodes applied */
  autoLayout?: DiagramLayout;
  layout?: DiagramLayout;
  layoutState: 'idle' | 'running' | 'error';
  layoutError?: string;
  message?: string;
  /** highlighted nets in click order; the last one is shown in the net panel */
  highlights: Highlight[];

  loadSources(name: string, files: SourceFile[], projectFiles?: SourceFile[]): void;
  setMessage(m?: string): void;
  setTop(top: string): void;
  /** show another level; remembers the current one for Back */
  setLevel(path: string): void;
  back(): void;
  up(): void;
  /** follow block port `port` of `block` into the instance's own level */
  followInto(block: string, port: string): boolean;
  /** follow the level's own port `port` up to the parent level */
  followUp(port: string): boolean;
  selectBlock(id?: string): void;
  clearPendingFocus(): void;
  setGenericsMode(m: GenericsMode): void;
  setShowTree(v: boolean): void;
  setShowGlue(v: boolean): void;
  /** change view toggles; re-runs the layout when one of them affects it */
  setView(patch: Partial<ViewSettings>): void;
  /** change the layout rules; re-elaborates when the clock / reset patterns change */
  setRules(rules: RuleSettings): void;
  /** fill colour of a block of the current level, for this instance or every instance of its entity */
  setBlockColor(blockId: string, scope: 'instance' | 'entity', color?: string): void;
  /** place a node of the current level by hand */
  moveNode(nodeId: string, x: number, y: number): void;
  /** forget the manual positions of the current level */
  resetPositions(): void;
  /** collapse / expand one bundle (node = block id or PINS_NODE) on the current level */
  toggleBundle(node: string, group: string): void;
  /** apply a `.vhdviz.json` text; returns warnings, throws when it is not a project file */
  importSettings(text: string): string[];
  /** the current settings as a `.vhdviz.json` file */
  exportSettings(): { name: string; text: string };
  resetSettings(): void;
  /** show a level and bring a block, port or net of it into view (search results, problems) */
  reveal(target: DiagnosticTarget): void;
  openSource(loc: SourceLoc | { file: string; line?: number }): void;
  closeSource(): void;
  setShowProblems(on: boolean): void;
  setShowSearch(on: boolean): void;
  highlightNet(net: string, additive: boolean): void;
  /** light several nets in one colour (a bundle) */
  highlightNets(nets: string[], additive: boolean): void;
  removeHighlight(net: string): void;
  clearHighlights(): void;
  focusNet(net: string): void;
}

let measure: Measure | undefined;
let hlSeq = 0;
const getMeasure = () => (measure ??= canvasMeasure());

export const useStore = create<State>((set, get) => {
  let layoutSeq = 0;
  const runLayout = async () => {
    const { project, levelPath, settings } = get();
    const level = project && levelPath ? project.result.levels[levelPath] : undefined;
    if (!project || !level) {
      set({ layout: undefined, autoLayout: undefined, layoutState: 'idle' });
      return;
    }
    const seq = ++layoutSeq;
    set({ layoutState: 'running', layoutError: undefined });
    try {
      const autoLayout = await layoutLevel(level, layoutOptions(settings, level.path), getMeasure(), String(project.id));
      if (seq !== layoutSeq) return;
      set({ autoLayout, layout: applyManual(autoLayout, settings.positions[level.path]), layoutState: 'idle' });
    } catch (e) {
      if (seq !== layoutSeq) return;
      set({ layoutState: 'error', layoutError: (e as Error).message });
    }
  };

  /** switch level; `target` carries the nets to light up and the port to focus there */
  const goTo = (path: string, pushHistory: boolean, target?: NetTarget) => {
    const { levelPath, history } = get();
    const highlights = target ? target.nets.map((net, i) => ({ net, color: HL_COLORS[i % HL_COLORS.length], seq: ++hlSeq })) : [];
    const pendingFocus = target ? { path, ...target.focus } : undefined;
    if (path === levelPath) {
      set({ highlights, pendingFocus, selectedBlock: undefined });
      return;
    }
    set({
      levelPath: path,
      history: pushHistory && levelPath ? [...history, levelPath].slice(-50) : history,
      highlights,
      pendingFocus,
      selectedBlock: undefined,
      layout: undefined,
      autoLayout: undefined,
    });
    void runLayout();
  };

  // settings are saved to localStorage shortly after every change
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const changeSettings = (settings: ProjectSettings, then?: 'layout' | 'manual') => {
    set({ settings });
    const key = get().storageKey;
    if (key) {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => saveLocal(key, get().settings), 250);
    }
    if (then === 'layout') void runLayout();
    if (then === 'manual') {
      const { autoLayout, levelPath } = get();
      if (autoLayout && levelPath) set({ layout: applyManual(autoLayout, settings.positions[levelPath]) });
    }
  };

  return {
    layoutState: 'idle',
    showProblems: false,
    showSearch: false,
    settings: defaultSettings(),
    settingsFrom: 'default',
    history: [],
    highlights: [],

    loadSources(name, files, projectFiles = []) {
      let file: ReturnType<typeof parseProjectFile> | undefined;
      const notes: string[] = [];
      for (const pf of projectFiles) {
        try {
          file = parseProjectFile(pf.text);
          notes.push(...file.warnings.map((w) => `${pf.path}: ${w}`));
          break;
        } catch (e) {
          notes.push(`${pf.path}: ${(e as Error).message}`);
        }
      }
      const storageKey = storageKeyFor(name, files);
      const { settings, from } = chooseSettings(loadLocal(storageKey), file);
      const project = buildProject(name, files, undefined, elabOptions(settings.rules));
      if (saveTimer) clearTimeout(saveTimer);
      set({
        project,
        settings,
        settingsFrom: from,
        storageKey,
        levelPath: project.result.hierarchy?.path,
        history: [],
        highlights: [],
        selectedBlock: undefined,
        pendingFocus: undefined,
        source: undefined,
        layout: undefined,
        autoLayout: undefined,
        message: notes.length ? notes.join('\n') : undefined,
      });
      void runLayout();
    },
    setMessage(message) {
      set({ message });
    },
    setTop(top) {
      const p = get().project;
      if (!p) return;
      const project = withTop(p, top);
      set({ project, levelPath: project.result.hierarchy?.path, history: [], highlights: [], selectedBlock: undefined, layout: undefined, autoLayout: undefined });
      void runLayout();
    },
    setLevel(path) {
      if (path === get().levelPath || !get().project?.result.levels[path]) return;
      goTo(path, true);
    },
    back() {
      const h = get().history;
      if (!h.length) return;
      set({ history: h.slice(0, -1) });
      goTo(h[h.length - 1], false);
    },
    up() {
      const { project, levelPath } = get();
      const parent = levelPath && hierarchyIndex(project?.result.hierarchy).parent.get(levelPath);
      if (parent) get().setLevel(parent);
    },
    followInto(block, port) {
      const { project, levelPath } = get();
      const target = project && levelPath ? followInto(project.result, levelPath, block, port) : undefined;
      if (!target) return false;
      goTo(target.path, true, target);
      return true;
    },
    followUp(port) {
      const { project, levelPath } = get();
      const target = project && levelPath ? followUp(project.result, levelPath, port) : undefined;
      if (!target) return false;
      goTo(target.path, true, target);
      return true;
    },
    selectBlock(selectedBlock) {
      if (selectedBlock !== get().selectedBlock) set({ selectedBlock });
    },
    clearPendingFocus() {
      if (get().pendingFocus) set({ pendingFocus: undefined });
    },
    setGenericsMode(genericsMode) {
      get().setView({ genericsMode });
    },
    setShowTree(showTree) {
      get().setView({ showTree });
    },
    setShowGlue(showGlue) {
      get().setView({ showGlue });
    },
    setView(patch) {
      const s = get().settings;
      const view = { ...s.view, ...patch };
      const relayout = LAYOUT_VIEW_KEYS.some((k) => view[k] !== s.view[k]);
      changeSettings({ ...s, view }, relayout ? 'layout' : undefined);
    },
    setRules(rules) {
      const { settings, project, levelPath, history } = get();
      const next = { ...settings, rules };
      const reelab =
        !!project &&
        (rules.clockPatterns.join('\n') !== settings.rules.clockPatterns.join('\n') ||
          rules.resetPatterns.join('\n') !== settings.rules.resetPatterns.join('\n'));
      if (!reelab || !project) {
        changeSettings(next, 'layout');
        return;
      }
      const p = withOptions(project, elabOptions(rules));
      const keep = levelPath && p.result.levels[levelPath] ? levelPath : p.result.hierarchy?.path;
      set({ project: p, levelPath: keep, history: history.filter((h) => !!p.result.levels[h]), highlights: [], layout: undefined, autoLayout: undefined });
      changeSettings(next, 'layout');
    },
    setBlockColor(blockId, scope, color) {
      const { settings, levelPath, project } = get();
      const b = levelPath ? project?.result.levels[levelPath]?.blocks.find((x) => x.id === blockId) : undefined;
      if (!b || !levelPath) return;
      const entity = { ...settings.colors.entity };
      const instance = { ...settings.colors.instance };
      const ik = instanceKey(levelPath, blockId);
      if (scope === 'entity') {
        if (color) entity[entityKey(b.entity)] = color;
        else delete entity[entityKey(b.entity)];
        // an entity colour replaces the instance override it would otherwise hide
        delete instance[ik];
      } else if (color) instance[ik] = color;
      else delete instance[ik];
      changeSettings({ ...settings, colors: { entity, instance } });
    },
    moveNode(nodeId, x, y) {
      const { settings, levelPath } = get();
      if (!levelPath) return;
      const lv = { ...(settings.positions[levelPath] ?? {}), [nodeId]: clampPos(x, y) };
      changeSettings({ ...settings, positions: { ...settings.positions, [levelPath]: lv } }, 'manual');
    },
    resetPositions() {
      const { settings, levelPath } = get();
      if (!levelPath || !settings.positions[levelPath]) return;
      const positions = { ...settings.positions };
      delete positions[levelPath];
      changeSettings({ ...settings, positions }, 'manual');
    },
    toggleBundle(node, group) {
      const { settings, levelPath } = get();
      if (!levelPath) return;
      const k = bundleToggleKey(node, group);
      const cur = settings.bundles[levelPath] ?? [];
      const list = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k].sort();
      const bundles = { ...settings.bundles };
      if (list.length) bundles[levelPath] = list;
      else delete bundles[levelPath];
      // a moved bundle pin / block keeps its place; nodes that change id (pins) fall back to auto
      changeSettings({ ...settings, bundles }, 'layout');
    },
    importSettings(text) {
      const f = parseProjectFile(text);
      const { settings, project } = get();
      const reelab =
        !!project &&
        (f.settings.rules.clockPatterns.join('\n') !== settings.rules.clockPatterns.join('\n') ||
          f.settings.rules.resetPatterns.join('\n') !== settings.rules.resetPatterns.join('\n'));
      if (reelab) {
        get().setRules(f.settings.rules);
      }
      changeSettings(f.settings, 'layout');
      set({ settingsFrom: 'file' });
      return f.warnings;
    },
    exportSettings() {
      const { project, settings } = get();
      const base = project ? (project.name === 'files' ? project.result.hierarchy?.entity ?? 'project' : project.name) : 'project';
      return { name: `${base}${FILE_SUFFIX}`, text: serializeProjectFile(base, settings) };
    },
    resetSettings() {
      const d = defaultSettings();
      get().setRules(d.rules);
      changeSettings(d, 'layout');
      set({ settingsFrom: 'default' });
    },
    highlightNet(net, additive) {
      const hs = get().highlights;
      const seq = ++hlSeq;
      if (get().selectedBlock) set({ selectedBlock: undefined });
      if (!additive) {
        set({ highlights: [{ net, color: HL_COLORS[0], seq }] });
        return;
      }
      if (hs.some((h) => h.net === net)) {
        set({ highlights: hs.filter((h) => h.net !== net) });
        return;
      }
      const used = new Set(hs.map((h) => h.color));
      const color = HL_COLORS.find((c) => !used.has(c)) ?? HL_COLORS[hs.length % HL_COLORS.length];
      set({ highlights: [...hs, { net, color, seq }] });
    },
    highlightNets(nets, additive) {
      if (nets.length === 1) return get().highlightNet(nets[0], additive);
      const hs = get().highlights;
      const seq = ++hlSeq;
      if (get().selectedBlock) set({ selectedBlock: undefined });
      if (!additive) {
        set({ highlights: nets.map((net) => ({ net, color: HL_COLORS[0], seq })) });
        return;
      }
      if (nets.every((n) => hs.some((h) => h.net === n))) {
        set({ highlights: hs.filter((h) => !nets.includes(h.net)) });
        return;
      }
      const used = new Set(hs.map((h) => h.color));
      const color = HL_COLORS.find((c) => !used.has(c)) ?? HL_COLORS[hs.length % HL_COLORS.length];
      set({ highlights: [...hs.filter((h) => !nets.includes(h.net)), ...nets.map((net) => ({ net, color, seq }))] });
    },
    removeHighlight(net) {
      set({ highlights: get().highlights.filter((h) => h.net !== net) });
    },
    clearHighlights() {
      set({ highlights: [] });
    },
    reveal(target) {
      const { project } = get();
      if (!project?.result.levels[target.path]) return;
      // light the net only when it is drawn (an unused signal has no wire and no port)
      const net = target.net && project.result.levels[target.path].nets.find((n) => n.id === target.net);
      const nets = net && net.connections.length ? [net.id] : [];
      goTo(target.path, true, { path: target.path, nets, focus: { block: target.block, port: target.port, net: target.net } });
      // a block without a net: show it in the details panel
      if (target.block && target.block !== BOUNDARY && !target.port && !target.net) set({ selectedBlock: target.block });
    },
    openSource(loc) {
      const files = get().project?.files;
      if (!files?.some((f) => f.path === loc.file)) return;
      set({ source: { file: loc.file, line: loc.line, seq: (get().source?.seq ?? 0) + 1 } });
    },
    closeSource() {
      set({ source: undefined });
    },
    setShowProblems(showProblems) {
      set({ showProblems });
    },
    setShowSearch(showSearch) {
      set({ showSearch });
    },
    focusNet(net) {
      const hs = get().highlights.filter((h) => h.net !== net);
      const existing = get().highlights.find((h) => h.net === net);
      set({ highlights: [...hs, { ...(existing ?? { net, color: HL_COLORS[0] }), seq: ++hlSeq }] });
    },
  };
});

export function currentLevel(s: { project?: Project; levelPath?: string }): LevelView | undefined {
  return s.project && s.levelPath ? s.project.result.levels[s.levelPath] : undefined;
}

/** view keys that change the computed layout */
const LAYOUT_VIEW_KEYS: (keyof ViewSettings)[] = ['showGlue', 'genericsMode', 'clockLabels', 'bundles', 'regions'];

/** elaboration options from the rules (invalid regexes are left out; the settings dialog reports them) */
export function elabOptions(r: RuleSettings): ElaborationOptions {
  const ok = (l: string[]) => l.filter((p) => compilePatterns([p]).res.length);
  return { clockPatterns: ok(r.clockPatterns), resetPatterns: ok(r.resetPatterns) };
}

export function layoutOptions(s: ProjectSettings, levelPath: string): LayoutOptions {
  return {
    showGlue: s.view.showGlue,
    generics: s.view.genericsMode,
    clockLabels: s.view.clockLabels,
    bundles: s.view.bundles,
    bundleToggles: s.bundles[levelPath] ?? [],
    interfaces: s.rules.interfaces,
    clockSources: s.rules.clockSources.filter((p) => compilePatterns([p]).res.length),
    regions: s.view.regions,
  };
}

/** localStorage key: the folder name; loose files are keyed by their names */
export function storageKeyFor(name: string, files: SourceFile[]): string {
  if (name !== 'files') return name;
  const names = files.map((f) => f.path.split('/').pop()!.toLowerCase()).sort().join(',');
  let h = 0;
  for (let i = 0; i < names.length; i++) h = (Math.imul(h, 31) + names.charCodeAt(i)) | 0;
  return `files:${(h >>> 0).toString(36)}`;
}
