/** Application state (zustand). Diagram geometry lives here; viewport (pan/zoom) lives in render/viewport. */
import { create } from 'zustand';
import type { HierarchyNode, LevelView } from '../model/types';
import type { DiagramLayout } from '../layout/types';
import { layoutLevel } from '../layout/layoutClient';
import { canvasMeasure, type Measure } from '../layout/geometry';
import { buildProject, withTop, type Project } from '../project/load';
import type { SourceFile } from '../frontends';

export const HL_COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d'];

export interface Highlight {
  net: string;
  color: string;
  /** bumps on every (re)activation; its parity restarts the blink animation of this net only */
  seq: number;
}

interface State {
  project?: Project;
  levelPath?: string;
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
  setLevel(path: string): void;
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
    const { project, levelPath, showGlue } = get();
    const level = project && levelPath ? project.result.levels[levelPath] : undefined;
    if (!project || !level) {
      set({ layout: undefined, layoutState: 'idle' });
      return;
    }
    const seq = ++layoutSeq;
    set({ layoutState: 'running', layoutError: undefined });
    try {
      const layout = await layoutLevel(level, { showGlue }, getMeasure(), String(project.id));
      if (seq !== layoutSeq) return;
      set({ layout, layoutState: 'idle' });
    } catch (e) {
      if (seq !== layoutSeq) return;
      set({ layoutState: 'error', layoutError: (e as Error).message });
    }
  };

  return {
    layoutState: 'idle',
    showGlue: true,
    highlights: [],

    loadSources(name, files) {
      const project = buildProject(name, files);
      set({
        project,
        levelPath: project.result.hierarchy?.path,
        highlights: [],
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
      set({ project, levelPath: project.result.hierarchy?.path, highlights: [], layout: undefined });
      void runLayout();
    },
    setLevel(levelPath) {
      if (levelPath === get().levelPath) return;
      set({ levelPath, highlights: [], layout: undefined });
      void runLayout();
    },
    setShowGlue(showGlue) {
      set({ showGlue });
      void runLayout();
    },
    highlightNet(net, additive) {
      const hs = get().highlights;
      const seq = ++hlSeq;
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

/** flatten the hierarchy for the (temporary) level selector */
export function levelList(h?: HierarchyNode): { path: string; label: string; depth: number }[] {
  const out: { path: string; label: string; depth: number }[] = [];
  const walk = (n: HierarchyNode, depth: number) => {
    if (!n.isBlackBox && !n.inactive) out.push({ path: n.path, label: depth ? `${n.instLabel} : ${n.entity}` : n.entity, depth });
    n.children.forEach((c) => walk(c, depth + 1));
  };
  if (h) walk(h, 0);
  return out;
}
