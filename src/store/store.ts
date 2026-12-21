/** Application state (zustand). Diagram geometry lives here; viewport (pan/zoom) lives in render/viewport. */
import { create } from 'zustand';
import type { LevelView } from '../model/types';
import type { DiagramLayout } from '../layout/types';
import { layoutLevel } from '../layout/layoutClient';
import { canvasMeasure, type Measure } from '../layout/geometry';
import { buildProject, withTop, type Project } from '../project/load';
import type { SourceFile } from '../frontends';
import { followInto, followUp, hierarchyIndex, type NetTarget } from './navigation';

export const HL_COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d'];

export interface Highlight {
  net: string;
  color: string;
  /** bumps on every (re)activation; its parity restarts the blink animation of this net only */
  seq: number;
}

export type GenericsMode = 'off' | 'changed' | 'all';

interface State {
  project?: Project;
  levelPath?: string;
  /** previously shown levels, for Back */
  history: string[];
  /** block (instance) shown in the details panel */
  selectedBlock?: string;
  /** port to bring into view once the next layout of `path` is shown */
  pendingFocus?: { path: string; block: string; port: string };
  /** generic values drawn inside the blocks */
  genericsMode: GenericsMode;
  showTree: boolean;
  layout?: DiagramLayout;
  layoutState: 'idle' | 'running' | 'error';
  layoutError?: string;
  message?: string;
  showGlue: boolean;
  /** highlighted nets in click order; the last one is shown in the net panel */
  highlights: Highlight[];

  loadSources(name: string, files: SourceFile[]): void;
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
  highlightNet(net: string, additive: boolean): void;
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
    const { project, levelPath, showGlue, genericsMode } = get();
    const level = project && levelPath ? project.result.levels[levelPath] : undefined;
    if (!project || !level) {
      set({ layout: undefined, layoutState: 'idle' });
      return;
    }
    const seq = ++layoutSeq;
    set({ layoutState: 'running', layoutError: undefined });
    try {
      const layout = await layoutLevel(level, { showGlue, generics: genericsMode }, getMeasure(), String(project.id));
      if (seq !== layoutSeq) return;
      set({ layout, layoutState: 'idle' });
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
    });
    void runLayout();
  };

  return {
    layoutState: 'idle',
    showGlue: true,
    genericsMode: 'changed',
    showTree: true,
    history: [],
    highlights: [],

    loadSources(name, files) {
      const project = buildProject(name, files);
      set({
        project,
        levelPath: project.result.hierarchy?.path,
        history: [],
        highlights: [],
        selectedBlock: undefined,
        pendingFocus: undefined,
        layout: undefined,
        message: undefined,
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
      set({ project, levelPath: project.result.hierarchy?.path, history: [], highlights: [], selectedBlock: undefined, layout: undefined });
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
      set({ genericsMode });
      void runLayout();
    },
    setShowTree(showTree) {
      set({ showTree });
    },
    setShowGlue(showGlue) {
      set({ showGlue });
      void runLayout();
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
    removeHighlight(net) {
      set({ highlights: get().highlights.filter((h) => h.net !== net) });
    },
    clearHighlights() {
      set({ highlights: [] });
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
