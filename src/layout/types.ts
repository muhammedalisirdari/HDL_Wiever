/** Render-ready diagram produced from a LevelView + ELK result. Absolute coordinates. */
import type { PortDir, TieKind } from '../model/types';
import type { BundleKind } from './rules';

export interface DBundle {
  /** interface group key (lower-case prefix) */
  key: string;
  name: string;
  kind: BundleKind;
  /** member port names */
  members: string[];
}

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
  /** text drawn in a pin */
  text?: string;
  /** collapsed bundle pin */
  bundle?: DBundle;
  /** produces clocks / resets (placed top-left) */
  clockSource?: boolean;
}

export interface DPort {
  id: string;
  nodeId: string;
  /** text of the row: the port name, or the bundle name */
  name: string;
  /** model port name (undefined for a collapsed bundle) */
  ref?: string;
  dir: PortDir;
  side: Side;
  /** attachment point on the node border */
  x: number;
  y: number;
  nets: string[];
  isBus: boolean;
  label?: { text: string; width?: string; x: number; y: number; w: number; h: number };
  tie?: { kind: TieKind; text: string };
  bundle?: DBundle;
  /** interface group the port belongs to (display name) */
  group?: string;
  /** first row of a new port group on its side: separator drawn above */
  sep?: boolean;
  /** connected by name only (label mode): drawn as a net flag, no wire */
  flag?: boolean;
}

export interface DEdge {
  id: string;
  /** first net of the edge */
  net: string;
  /** all nets carried (an aggregated bundle edge carries several) */
  nets: string[];
  bundle?: boolean;
  isBus: boolean;
  /** ELK port ids of the two ends (DPort.id) */
  src: string;
  dst: string;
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
  parentId?: string;
}

/** background area behind blocks joined by the same interface */
export interface DRegion {
  id: string;
  label: string;
  kind?: BundleKind;
  nodes: string[];
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DiagramLayout {
  path: string;
  width: number;
  height: number;
  nodes: DNode[];
  ports: DPort[];
  edges: DEdge[];
  frames: DFrame[];
  regions: DRegion[];
  /** nets connected by label only */
  labelNets: string[];
  /** time spent in ELK (ms) */
  elkMs?: number;
  /** ELK rejected the placement hints and the level was laid out without them (the error) */
  relaxed?: string;
  /** options the layout was computed with (render draws generic rows to match) */
  options?: LayoutOptions;
}

export interface LayoutOptions {
  showGlue: boolean;
  /** generic values inside instance blocks: none, only those set in the generic map, or all */
  generics?: 'off' | 'changed' | 'all';
  /** clock / reset nets drawn as net labels (flags) instead of wires */
  clockLabels?: boolean;
  /** interface prefixes (`*` = any letters / digits) whose ports are grouped together */
  interfaces?: string[];
  /** recognised AXI / AXI-Stream interfaces are collapsed into one bundle port by default */
  bundles?: boolean;
  /** `${node}|${group}` keys whose bundle state is the opposite of the default (this level only) */
  bundleToggles?: string[];
  /** regexes for the entity / label of clock and reset generators */
  clockSources?: string[];
  /** keep blocks joined by an interface together in a shaded region */
  regions?: boolean;
}
