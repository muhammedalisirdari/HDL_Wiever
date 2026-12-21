import { describe, expect, it } from 'vitest';
import ELK from 'elkjs/lib/elk.bundled.js';
import { join } from 'node:path';
import { elaborate, isStub } from '../src/elaborate';
import { parseSources } from '../src/frontends';
import { loadDir, parse } from './helpers';
import { buildElkGraph } from '../src/layout/buildElkGraph';
import { extractLayout } from '../src/layout/extract';
import { approxMeasure } from '../src/layout/geometry';
import { withoutPlacementHints } from '../src/layout/hints';
import { DEFAULT_CLOCK_SOURCE_PATTERNS, DEFAULT_INTERFACE_PREFIXES } from '../src/layout/rules';
import type { LayoutOptions } from '../src/layout/types';
import type { ArchitectureUnit } from '../src/model/types';
import type { ElkNode } from 'elkjs/lib/elk-api';

// a top with ten IP cores given as synthesis stubs: clocking wizard -> reset generator chain, a PS with
// AXI masters, an interconnect, AXI peripherals, a DMA with AXI-Stream, a FIFO, an ILA and a BRAM
const files = loadDir(join(__dirname, 'fixtures', 'ip_system'));
const result = elaborate(parseSources(files));
const top = result.levels['system_top'];

const OPTS: LayoutOptions = {
  showGlue: true,
  generics: 'changed',
  clockLabels: true,
  bundles: true,
  regions: true,
  interfaces: DEFAULT_INTERFACE_PREFIXES,
  clockSources: DEFAULT_CLOCK_SOURCE_PATTERNS,
  bundleToggles: [],
};

const LC = 'elk.layered.layering.layerConstraint';
const nodesOf = (g: ElkNode): ElkNode[] => (g.children ?? []).flatMap((c) => [c, ...nodesOf(c)]);

describe('IP core stubs', () => {
  it('recognises synthesis stubs', () => {
    const r = parse(`entity e is port (a : in bit); end;
architecture stub of e is
attribute syn_black_box : boolean;
attribute syn_black_box of stub : architecture is true;
begin
end;
architecture rtl of e is begin end;
architecture x of e is attribute black_box of x : architecture is true; begin end;`);
    const archs = r.units.filter((u): u is ArchitectureUnit => u.unit === 'architecture');
    expect(archs.map((a) => [a.name, !!a.decls.blackBox])).toEqual([['stub', true], ['rtl', false], ['x', true]]);
    expect(archs.map(isStub)).toEqual([true, false, true]);
  });

  it('draws them as black boxes without levels or warnings of their own', () => {
    expect(Object.keys(result.levels)).toEqual(['system_top']);
    const ips = top.blocks.filter((b) => b.kind === 'instance');
    expect(ips).toHaveLength(10);
    expect(ips.every((b) => b.isBlackBox && !b.childPath)).toBe(true);
    // the ports come from the stubs: the PS has its full AXI master
    expect(ips.find((b) => b.label === 'u_ps')!.ports.length).toBeGreaterThan(40);
    expect(result.hierarchy!.children.every((c) => c.isBlackBox)).toBe(true);
    expect(result.design.diagnostics.filter((d) => d.code === 'undriven-signal')).toEqual([]);
  });
});

describe('clock generators feeding each other', () => {
  it('only the first one in the chain is pulled into the first layer', () => {
    const b = buildElkGraph(top, OPTS, approxMeasure);
    const first = nodesOf(b.graph)
      .filter((n) => n.layoutOptions?.[LC] === 'FIRST')
      .map((n) => n.id);
    // clk_wiz drives proc_sys_reset (clk_out1, locked): both are clock sources, only clk_wiz may be FIRST
    expect(first).toEqual(['b:u_clk']);
  });

  it('lays out the top level with every option on', async () => {
    for (const clockLabels of [true, false])
      for (const regions of [true, false]) {
        const o = { ...OPTS, clockLabels, regions };
        const b = buildElkGraph(top, o, approxMeasure);
        const d = extractLayout(top, b, await new ELK().layout(b.graph), approxMeasure);
        expect(d.nodes.filter((n) => n.kind !== 'pin')).toHaveLength(top.blocks.length);
        expect(d.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
      }
  });
});

describe('fallback without placement hints', () => {
  it('strips FIRST / LAST and ordering hints, keeps the pin constraints', () => {
    const g: ElkNode = {
      id: 'root',
      children: [
        { id: 'a', layoutOptions: { [LC]: 'FIRST', 'elk.priority': '100' } },
        { id: 'p', layoutOptions: { [LC]: 'FIRST_SEPARATE', 'elk.layered.crossingMinimization.positionChoiceConstraint': '0' } },
        { id: 'r', children: [{ id: 'b', layoutOptions: { [LC]: 'LAST' } }] },
      ],
    };
    const plain = withoutPlacementHints(g)!;
    expect(plain.children![0].layoutOptions).toEqual({});
    expect(plain.children![1].layoutOptions).toEqual({ [LC]: 'FIRST_SEPARATE' });
    expect(plain.children![2].children![0].layoutOptions).toEqual({});
    // the original is untouched
    expect(g.children![0].layoutOptions![LC]).toBe('FIRST');
    expect(withoutPlacementHints({ id: 'x', children: [{ id: 'y' }] })).toBeUndefined();
  });

  it('ELK refuses a FIRST node fed by another FIRST node, and accepts the stripped graph', async () => {
    const node = (id: string, lc?: string): ElkNode => ({
      id,
      width: 20,
      height: 20,
      ports: [
        { id: `${id}#i`, width: 2, height: 2, layoutOptions: { 'elk.port.side': 'WEST' } },
        { id: `${id}#o`, width: 2, height: 2, layoutOptions: { 'elk.port.side': 'EAST' } },
      ],
      layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE', ...(lc ? { [LC]: lc } : {}) },
    });
    const g: ElkNode = {
      id: 'root',
      layoutOptions: { 'elk.algorithm': 'layered' },
      children: [node('a', 'FIRST'), node('b', 'FIRST'), node('c')],
      edges: [
        { id: 'e1', sources: ['a#o'], targets: ['b#i'] },
        { id: 'e2', sources: ['b#o'], targets: ['c#i'] },
      ],
    };
    await expect(new ELK().layout(structuredClone(g))).rejects.toThrow(/FIRST/);
    const out = await new ELK().layout(withoutPlacementHints(g)!);
    expect(out.children!.every((c) => c.x !== undefined)).toBe(true);
  });
});
