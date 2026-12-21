/** Render-ready diagram produced from a LevelView + ELK result. Absolute coordinates. */
import type { PortDir, TieKind } from '../model/types';

export type Side = 'W' | 'E';

export interface DNode {
  /** ELK id, e.g. `b:u_regs`, `p:clk`, `f:g_taps` */
  id: string;
  kind: 'block' | 'glue' | 'pin';
  /** block id in the LevelView (blocks / glue) or entity port name (pins) */
  ref: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dir?: PortDir; // pins
  frameId?: string;
}

export interface DPort {
  id: string;
  nodeId: string;
  /** port name (block port or pin name) */
  name: string;
  dir: PortDir;
  side: Side;
  /** attachment point on the node border */
  x: number;
  y: number;
  nets: string[];
  isBus: boolean;
  label?: { text: string; width?: string; x: number; y: number; w: number; h: number };
  tie?: { kind: TieKind; text: string };
}

export interface DEdge {
  id: string;
  net: string;
  isBus: boolean;
  /** polylines (one per ELK section) */
  paths: [number, number][][];
  junctions: [number, number][];
}

export interface DFrame {
  id: string;
  label: string;
  header: string;
  badge?: string;
  branch?: string;
  inactive?: boolean;
  genKind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
}

export interface DiagramLayout {
  path: string;
  width: number;
  height: number;
  nodes: DNode[];
  ports: DPort[];
  edges: DEdge[];
  frames: DFrame[];
  /** time spent in ELK (ms) */
  elkMs?: number;
  /** options the layout was computed with (render draws generic rows to match) */
  options?: LayoutOptions;
}

export interface LayoutOptions {
  showGlue: boolean;
  /** generic values inside instance blocks: none, only those set in the generic map, or all */
  generics?: 'off' | 'changed' | 'all';
}
