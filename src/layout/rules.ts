/**
 * Layout rules that do not depend on ELK: which ports belong together (clock, reset, interface
 * groups, AXI / AXI-Stream bundles), the port order inside a block and which blocks produce clocks.
 * All functions are pure so they can be unit-tested and reused by render and panels.
 */
import type { BlockNode, BlockPort, LevelView, PortDir } from '../model/types';

export type BundleKind = 'axi4' | 'axi4lite' | 'axis';

export interface PortGroup {
  /** 'clock', 'reset', 'other' or the lower-case interface prefix, e.g. `s_axi_` */
  key: string;
  kind: 'clock' | 'reset' | 'bundle' | 'prefix' | 'other';
  /** display name: `s_axi`, `uart` */
  name: string;
  bundle?: BundleKind;
  /** member ports in source order */
  ports: BlockPort[];
}

export const BUNDLE_LABEL: Record<BundleKind, string> = { axi4: 'AXI4', axi4lite: 'AXI4-Lite', axis: 'AXI4-Stream' };

/** interface prefixes grouped by default; `*` matches any run of letters / digits */
export const DEFAULT_INTERFACE_PREFIXES = [
  's_axi_',
  'm_axi_',
  's_axis_',
  'm_axis_',
  's*_axi_',
  'm*_axi_',
  's*_axis_',
  'm*_axis_',
  'axi_',
  'axis_',
  'apb_',
  'ahb_',
  'spi_',
  'qspi_',
  'uart_',
  'i2c_',
  'ddr_',
  'ddr3_',
  'ddr4_',
  'eth_',
  'mdio_',
  'rgmii_',
  'gmii_',
  'mii_',
  'pcie_',
  'jtag_',
  'gpio_',
  'sd_',
  'hdmi_',
  'usb_',
];

/** entity / instance names of blocks that make clocks or resets, placed top-left */
export const DEFAULT_CLOCK_SOURCE_PATTERNS = [
  'mmcm',
  'pll',
  'clk_?wiz',
  'dcm',
  'bufg',
  'cl(oc)?k_?(rst_?|reset_?)?gen',
  'clock_?(and_?)?reset',
  '(rst|reset)_?(gen|sync|ctrl|ctl)',
];

const AXI_LITE = [
  'awaddr', 'awprot', 'awvalid', 'awready',
  'wdata', 'wstrb', 'wvalid', 'wready',
  'bresp', 'bvalid', 'bready',
  'araddr', 'arprot', 'arvalid', 'arready',
  'rdata', 'rresp', 'rvalid', 'rready',
];
const AXI_FULL_ONLY = [
  'awid', 'awlen', 'awsize', 'awburst', 'awlock', 'awcache', 'awqos', 'awregion', 'awuser',
  'wid', 'wlast', 'wuser', 'bid', 'buser',
  'arid', 'arlen', 'arsize', 'arburst', 'arlock', 'arcache', 'arqos', 'arregion', 'aruser',
  'rid', 'rlast', 'ruser',
];
const AXIS = ['tdata', 'tvalid', 'tready', 'tlast', 'tkeep', 'tstrb', 'tuser', 'tid', 'tdest'];
const AXI_SET = new Set([...AXI_LITE, ...AXI_FULL_ONLY]);
const AXI_FULL_SET = new Set(AXI_FULL_ONLY);
const AXIS_SET = new Set(AXIS);
const SUFFIX_RE = new RegExp(`^(.*_)?(${[...AXI_SET, ...AXIS_SET].join('|')})$`, 'i');

/** compile an interface prefix (`s*_axi_`) to an anchored, case-insensitive regex */
export function prefixRegex(prefix: string): RegExp {
  const body = prefix
    .trim()
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[a-z0-9]*');
  return new RegExp(`^${body}`, 'i');
}

/** compile a list of user regexes; invalid ones are reported instead of thrown */
export function compilePatterns(list: string[]): { res: RegExp[]; errors: { pattern: string; message: string }[] } {
  const res: RegExp[] = [];
  const errors: { pattern: string; message: string }[] = [];
  for (const p of list) {
    if (!p.trim()) continue;
    try {
      res.push(new RegExp(p.trim(), 'i'));
    } catch (e) {
      errors.push({ pattern: p, message: (e as Error).message });
    }
  }
  return { res, errors };
}

const displayName = (prefix: string) => prefix.replace(/_+$/, '') || prefix;

/** AXI / AXIS bundle kind of a set of suffixes (port names minus the common prefix) */
export function bundleKind(suffixes: string[]): BundleKind | undefined {
  const s = suffixes.map((x) => x.toLowerCase());
  const axi = s.filter((x) => AXI_SET.has(x));
  const axis = s.filter((x) => AXIS_SET.has(x));
  if (axi.length >= 3 && axi.some((x) => /^(aw|w|ar|r)valid$/.test(x))) return axi.some((x) => AXI_FULL_SET.has(x)) ? 'axi4' : 'axi4lite';
  if (axis.length >= 2 && axis.some((x) => x === 'tvalid' || x === 'tdata')) return 'axis';
  return undefined;
}

/**
 * Split ports into groups: clocks, resets, recognised AXI / AXIS bundles, configured interface prefixes
 * (at least two ports each), the rest. Groups are ordered clock, reset, then by first appearance in the
 * source; ports keep their source order inside a group.
 */
export function groupPorts(ports: BlockPort[], prefixes: RegExp[]): PortGroup[] {
  const clock: BlockPort[] = [];
  const reset: BlockPort[] = [];
  const rest: BlockPort[] = [];
  for (const p of ports) (p.isClock ? clock : p.isReset ? reset : rest).push(p);

  // bundles: prefixes inferred from AXI / AXIS signal suffixes
  const cand = new Map<string, BlockPort[]>();
  for (const p of rest) {
    const m = SUFFIX_RE.exec(p.name);
    if (!m) continue;
    const pre = (m[1] ?? '').toLowerCase();
    const l = cand.get(pre) ?? [];
    l.push(p);
    cand.set(pre, l);
  }
  const groupOf = new Map<BlockPort, string>();
  const groups = new Map<string, PortGroup>();
  for (const [pre, members] of cand) {
    const kind = bundleKind(members.map((p) => p.name.slice(pre.length)));
    if (!kind) continue;
    // a named prefix also takes its other (non AXI) signals, e.g. s_axi_aclken
    const all = pre ? rest.filter((p) => p.name.toLowerCase().startsWith(pre) && !groupOf.has(p)) : members;
    const key = pre || `@${kind}`;
    groups.set(key, { key, kind: 'bundle', name: pre ? displayName(pre) : kind, bundle: kind, ports: [] });
    for (const p of all) groupOf.set(p, key);
  }
  // configured prefixes: longest match wins
  const byPrefix = new Map<string, BlockPort[]>();
  for (const p of rest) {
    if (groupOf.has(p)) continue;
    let best = '';
    for (const re of prefixes) {
      const m = re.exec(p.name);
      if (m && m[0].length > best.length && m[0].length < p.name.length) best = m[0];
    }
    if (!best) continue;
    const k = best.toLowerCase();
    const l = byPrefix.get(k) ?? [];
    l.push(p);
    byPrefix.set(k, l);
  }
  for (const [k, members] of byPrefix) {
    if (members.length < 2 || groups.has(k)) continue;
    groups.set(k, { key: k, kind: 'prefix', name: displayName(k), ports: [] });
    for (const p of members) groupOf.set(p, k);
  }

  const out: PortGroup[] = [];
  if (clock.length) out.push({ key: 'clock', kind: 'clock', name: 'clock', ports: clock });
  if (reset.length) out.push({ key: 'reset', kind: 'reset', name: 'reset', ports: reset });
  const other: PortGroup = { key: 'other', kind: 'other', name: '', ports: [] };
  const seen = new Set<string>();
  for (const p of rest) {
    const k = groupOf.get(p);
    if (!k) {
      other.ports.push(p);
      continue;
    }
    const g = groups.get(k)!;
    g.ports.push(p);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(g);
    }
  }
  if (other.ports.length) out.push(other);
  return out;
}

/** block port order: clock, reset, interface groups, then source order */
export function orderedPorts(ports: BlockPort[], prefixes: RegExp[]): BlockPort[] {
  return groupPorts(ports, prefixes).flatMap((g) => g.ports);
}

/** side a collapsed bundle is drawn on: slave interfaces in (west), master interfaces out (east) */
export function bundleSide(g: PortGroup): 'W' | 'E' {
  if (/^s(\d*|lave)_/i.test(g.key)) return 'W';
  if (/^m(\d*|aster)_/i.test(g.key)) return 'E';
  const ins = g.ports.filter((p) => p.dir === 'in').length;
  return ins * 2 >= g.ports.length ? 'W' : 'E';
}

/** direction a collapsed bundle is drawn with (`in` = west on blocks, a left-hand pin at the border) */
export const bundleDir = (g: PortGroup): PortDir => (bundleSide(g) === 'W' ? 'in' : 'out');

/**
 * Blocks that produce clocks or resets for the level: instances whose output drives a clock / reset
 * net, or whose entity or label matches a clock-source pattern (MMCM, PLL, clk_wiz, reset generator…).
 */
export function clockSources(level: LevelView, patterns: RegExp[]): Set<string> {
  const special = new Set(level.nets.filter((n) => n.isClock || n.isReset).map((n) => n.id));
  const out = new Set<string>();
  for (const b of level.blocks) {
    if (b.kind !== 'instance') continue;
    const drives = b.ports.some((p) => p.dir !== 'in' && (p.isClock || p.isReset || p.nets.some((n) => special.has(n))));
    if (drives || patterns.some((re) => re.test(b.entity) || re.test(b.label))) out.add(b.id);
  }
  return out;
}

/** clock nets a block is clocked by (its clock input ports' nets), in port order */
export function blockClockNets(b: BlockNode): string[] {
  const out: string[] = [];
  for (const p of b.ports) if (p.isClock && p.dir === 'in') for (const n of p.nets) if (!out.includes(n)) out.push(n);
  if (b.kind === 'glue') for (const p of b.ports) if (p.isClock) for (const n of p.nets) if (!out.includes(n)) out.push(n);
  return out;
}
