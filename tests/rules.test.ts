import { describe, expect, it } from 'vitest';
import ELK from 'elkjs/lib/elk.bundled.js';
import { elaborate } from '../src/elaborate';
import { parseExamples } from './helpers';
import {
  bundleKind,
  bundleSide,
  clockSources,
  compilePatterns,
  DEFAULT_CLOCK_SOURCE_PATTERNS,
  DEFAULT_INTERFACE_PREFIXES,
  groupPorts,
  orderedPorts,
  prefixRegex,
} from '../src/layout/rules';
import { blockGeometry, buildElkGraph, nodeId } from '../src/layout/buildElkGraph';
import { extractLayout } from '../src/layout/extract';
import { approxMeasure } from '../src/layout/geometry';
import type { BlockPort, LevelView, PortDir } from '../src/model/types';
import type { LayoutOptions } from '../src/layout/types';

const port = (name: string, dir: PortDir = 'in', extra: Partial<BlockPort> = {}): BlockPort => ({
  name,
  dir,
  type: 'std_logic',
  isBus: false,
  actuals: [],
  nets: [name],
  ...extra,
});
const prefixes = DEFAULT_INTERFACE_PREFIXES.map(prefixRegex);
const result = elaborate(parseExamples());
const ALL: LayoutOptions = {
  showGlue: true,
  clockLabels: true,
  bundles: true,
  interfaces: DEFAULT_INTERFACE_PREFIXES,
  clockSources: DEFAULT_CLOCK_SOURCE_PATTERNS,
};

async function layout(lv: LevelView, opts: LayoutOptions) {
  const b = buildElkGraph(lv, opts, approxMeasure);
  return { build: b, d: extractLayout(lv, b, await new ELK().layout(b.graph), approxMeasure) };
}

describe('interface rules', () => {
  it('compiles glob prefixes', () => {
    expect(prefixRegex('s*_axi_').test('S00_AXI_awaddr')).toBe(true);
    expect(prefixRegex('s*_axi_').test('s_axis_tdata')).toBe(false);
    expect(prefixRegex('uart_').test('my_uart_tx')).toBe(false);
  });

  it('recognises AXI4, AXI4-Lite and AXI-Stream', () => {
    expect(bundleKind(['awaddr', 'awvalid', 'awready', 'wdata'])).toBe('axi4lite');
    expect(bundleKind(['awaddr', 'awlen', 'awvalid', 'rlast'])).toBe('axi4');
    expect(bundleKind(['tdata', 'tvalid', 'tready'])).toBe('axis');
    expect(bundleKind(['tready'])).toBeUndefined();
    expect(bundleKind(['data', 'valid'])).toBeUndefined();
  });

  it('orders ports clock, reset, interfaces, rest', () => {
    const ports = [
      port('enable'),
      port('s_axis_tdata', 'in'),
      port('aresetn', 'in', { isReset: true }),
      port('spi_sclk', 'out'),
      port('s_axis_tvalid'),
      port('aclk', 'in', { isClock: true }),
      port('spi_mosi', 'out'),
      port('s_axis_tready', 'out'),
      port('uart_tx', 'out'),
      port('count', 'out'),
    ];
    const g = groupPorts(ports, prefixes);
    expect(g.map((x) => x.key)).toEqual(['clock', 'reset', 's_axis_', 'spi_', 'other']);
    expect(g[2]).toMatchObject({ kind: 'bundle', bundle: 'axis', name: 's_axis' });
    expect(g[3].kind).toBe('prefix');
    // a single uart_ port is not a group of its own
    expect(g[4].ports.map((p) => p.name)).toEqual(['enable', 'uart_tx', 'count']);
    expect(orderedPorts(ports, prefixes).map((p) => p.name)).toEqual([
      'aclk',
      'aresetn',
      's_axis_tdata',
      's_axis_tvalid',
      's_axis_tready',
      'spi_sclk',
      'spi_mosi',
      'enable',
      'uart_tx',
      'count',
    ]);
  });

  it('infers bundle prefixes that are not in the list', () => {
    const g = groupPorts([port('adc0_tdata'), port('adc0_tvalid'), port('adc0_tready', 'out'), port('x')], []);
    expect(g[0]).toMatchObject({ key: 'adc0_', kind: 'bundle', bundle: 'axis' });
  });

  it('puts slave bundles west and master bundles east', () => {
    const [s] = groupPorts([port('s_axis_tdata'), port('s_axis_tvalid'), port('s_axis_tready', 'out')], []);
    const [m] = groupPorts([port('m_axis_tdata', 'out'), port('m_axis_tvalid', 'out'), port('m_axis_tready')], []);
    expect(bundleSide(s)).toBe('W');
    expect(bundleSide(m)).toBe('E');
  });

  it('reports invalid user regexes instead of throwing', () => {
    const { res, errors } = compilePatterns(['clk', '(', '']);
    expect(res.length).toBe(1);
    expect(errors[0].pattern).toBe('(');
  });

  it('finds the clock / reset generator of the example top', () => {
    const lv = result.levels['top_soc'];
    expect([...clockSources(lv, compilePatterns(DEFAULT_CLOCK_SOURCE_PATTERNS).res)]).toEqual(['u_clk_rst']);
    const cr = result.levels['top_soc/u_clk_rst'];
    expect(clockSources(cr, []).has('u_mmcm')).toBe(true);
  });
});

describe('layout with the phase 4 rules', () => {
  it('collapses the AXI-Lite and AXI-Stream interfaces into bundles', async () => {
    const lv = result.levels['top_soc'];
    const { d } = await layout(lv, ALL);
    // the 17 s_axi_* pins become one bundle pin
    const pin = d.nodes.find((n) => n.id === nodeId.pin('@s_axi_'))!;
    expect(pin.bundle).toMatchObject({ kind: 'axi4lite', name: 's_axi' });
    expect(pin.bundle!.members.length).toBe(17);
    expect(d.nodes.filter((n) => n.kind === 'pin' && n.ref.startsWith('s_axi_')).length).toBe(0);
    const regs = d.ports.filter((p) => p.nodeId === nodeId.block('u_regs') && p.bundle);
    expect(regs.map((p) => [p.name, p.side])).toEqual([['s_axi', 'W']]);
    // one aggregated edge carries all 17 nets between the pin and u_regs
    const e = d.edges.find((x) => x.bundle && x.nets.includes('s_axi_awaddr'))!;
    expect(e.nets.length).toBe(17);
    expect(e.src).toBe(pin.id + '#@s_axi_');
    // uart m_axis -> stream s_axis (rx_t*): one edge, oriented by the majority of drivers
    const ax = d.edges.find((x) => x.bundle && x.nets.includes('rx_tdata'))!;
    expect(ax.nets.sort()).toEqual(['rx_tdata', 'rx_tready', 'rx_tvalid']);
    expect(ax.src.startsWith(nodeId.block('u_uart'))).toBe(true);
    // bundle edges start or end on a bundle port, and both ends on a port of the edge
    for (const x of d.edges.filter((y) => y.bundle)) {
      const ends = [x.paths[0][0], x.paths.at(-1)!.at(-1)!];
      const at = ([px, py]: [number, number]) => d.ports.filter((p) => Math.abs(p.x - px) < 0.5 && Math.abs(p.y - py) < 0.5);
      expect(ends.some((e) => at(e).some((p) => p.bundle)), x.id).toBe(true);
      for (const e of ends) expect(at(e).some((p) => p.id === x.src || p.id === x.dst), x.id).toBe(true);
    }
  });

  it('expands a single bundle through a toggle', async () => {
    const lv = result.levels['top_soc'];
    const { d } = await layout(lv, { ...ALL, bundleToggles: ['u_regs|s_axi_'] });
    expect(d.ports.some((p) => p.nodeId === nodeId.block('u_regs') && p.bundle)).toBe(false);
    expect(d.ports.filter((p) => p.nodeId === nodeId.block('u_regs') && p.group === 's_axi').length).toBe(17);
    // the pin side stays collapsed; its edges now fan out to the 17 single ports
    const e = d.edges.filter((x) => x.src === nodeId.pin('@s_axi_') + '#@s_axi_' || x.dst === nodeId.pin('@s_axi_') + '#@s_axi_');
    expect(e.length).toBe(17);
  });

  it('draws clock and reset nets as labels and puts their pins and generators top-left', async () => {
    const lv = result.levels['top_soc'];
    const { d } = await layout(lv, ALL);
    // distributed clock / reset nets and everything driven by the generator become labels ...
    expect(d.labelNets.sort()).toEqual(['clk_sys', 'mmcm_locked', 'rst_sys', 'rst_sys_n']);
    expect(d.edges.some((e) => d.labelNets.includes(e.net))).toBe(false);
    // ... while the board clock / reset inputs stay wired to the generator
    for (const net of ['sys_clk_p', 'sys_clk_n', 'ext_rst_n']) expect(d.edges.filter((e) => e.net === net).length).toBe(1);
    const flags = d.ports.filter((p) => p.flag);
    // the generator output shows the flag too, the wired inputs do not
    expect(flags.some((p) => p.nodeId === nodeId.block('u_clk_rst') && p.ref === 'clk_sys')).toBe(true);
    expect(flags.some((p) => p.ref === 'clk_in_p' || p.nodeId === nodeId.pin('sys_clk_p'))).toBe(false);
    expect(flags.some((p) => p.nodeId === nodeId.block('u_regs') && p.ref === 's_axi_aclk' && p.label?.text === 'clk_sys')).toBe(true);
    // glue ports clocked by clk_sys get a label too
    expect(flags.some((p) => p.nodeId.startsWith('b:glue') && p.label?.text === 'clk_sys')).toBe(true);
    const gen = d.nodes.find((n) => n.id === nodeId.block('u_clk_rst'))!;
    expect(gen.clockSource).toBe(true);
    const blocks = d.nodes.filter((n) => n.kind !== 'pin');
    expect(gen.x).toBe(Math.min(...blocks.map((n) => n.x)));
    expect(gen.y).toBe(Math.min(...blocks.filter((n) => n.x === gen.x).map((n) => n.y)));
    const inPins = d.nodes.filter((n) => n.kind === 'pin' && n.dir === 'in').sort((a, b) => a.y - b.y);
    expect(inPins.slice(0, 3).map((n) => n.ref).sort()).toEqual(['ext_rst_n', 'sys_clk_n', 'sys_clk_p']);
  });

  it('keeps point-to-point clock nets wired and stacks unwired clock pins on top', async () => {
    const tap = result.levels['top_soc/u_stream/g_taps/u_tap'];
    const { d } = await layout(tap, ALL);
    expect(d.labelNets).toEqual([]);
    const regs = result.levels['top_soc/u_regs'];
    const r = (await layout(regs, ALL)).d;
    const pins = r.nodes.filter((n) => n.kind === 'pin' && n.dir === 'in').sort((a, b) => a.y - b.y);
    expect(pins.slice(0, 2).map((n) => n.ref)).toEqual(['s_axi_aclk', 's_axi_aresetn']);
    for (let i = 0; i < r.nodes.length; i++)
      for (let j = i + 1; j < r.nodes.length; j++) {
        const a = r.nodes[i];
        const b = r.nodes[j];
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.id} / ${b.id}`).toBe(false);
      }
    // the generator of the clock level sits top-left, ahead of the reset logic
    const cr = (await layout(result.levels['top_soc/u_clk_rst'], ALL)).d;
    const mmcm = cr.nodes.find((n) => n.id === nodeId.block('u_mmcm'))!;
    expect(mmcm.y).toBe(Math.min(...cr.nodes.filter((n) => n.kind !== 'pin').map((n) => n.y)));
  });

  it('orders block ports and separates the groups', () => {
    const lv = result.levels['top_soc'];
    const regs = lv.blocks.find((b) => b.id === 'u_regs')!;
    const g = blockGeometry(regs, approxMeasure, 'off', { prefixes });
    const west = g.rows.filter((r) => r.side === 'W');
    expect(west.slice(0, 2).map((r) => r.name)).toEqual(['s_axi_aclk', 's_axi_aresetn']);
    expect(west[2].sep).toBe(true);
    expect(west[2].group?.name).toBe('s_axi');
    // a separator adds a gap
    expect(west[2].y - west[1].y).toBeGreaterThan(west[1].y - west[0].y);
  });

  it('keeps blocks joined by an interface together in a region', async () => {
    const lv = result.levels['top_soc'];
    const { d } = await layout(lv, { ...ALL, regions: true });
    const axis = d.regions.find((r) => r.nodes.includes(nodeId.block('u_stream')))!;
    expect(axis.nodes.sort()).toEqual([nodeId.block('u_stream'), nodeId.block('u_uart')]);
    expect(axis.kind).toBe('axis');
    expect(axis.label).toContain('AXI4-Stream');
    // the AXI-Lite slave alone (its partner is the border pin) is no region
    expect(d.regions.some((r) => r.nodes.includes(nodeId.block('u_regs')))).toBe(false);
    for (const r of d.regions)
      for (const n of d.nodes) {
        const inside = n.x >= r.x && n.y >= r.y && n.x + n.w <= r.x + r.w && n.y + n.h <= r.y + r.h;
        const overlaps = n.x < r.x + r.w && r.x < n.x + n.w && n.y < r.y + r.h && r.y < n.y + n.h;
        if (r.nodes.includes(n.id)) expect(inside, n.id).toBe(true);
        else expect(overlaps, `${n.id} overlaps ${r.id}`).toBe(false);
      }
    // no regions unless asked for
    expect((await layout(lv, ALL)).d.regions).toEqual([]);
  });

  it('keeps every example level consistent with all rules on', async () => {
    for (const lv of Object.values(result.levels)) {
      const { d } = await layout(lv, ALL);
      // every non-label net endpoint pair is drawn
      for (const e of d.edges) expect(e.paths.length).toBeGreaterThan(0);
      const ids = new Set(d.ports.map((p) => p.id));
      for (const e of d.edges) {
        expect(ids.has(e.src), `${lv.path} ${e.id}`).toBe(true);
        expect(ids.has(e.dst), `${lv.path} ${e.id}`).toBe(true);
      }
    }
  });
});
