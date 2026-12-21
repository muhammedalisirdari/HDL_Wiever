import { describe, expect, it } from 'vitest';
import ELK from 'elkjs/lib/elk.bundled.js';
import { elaborate, Elaborator } from '../src/elaborate';
import { parseSources } from '../src/frontends';
import { parseExamples } from './helpers';
import { syntheticProject } from './perf.test';
import { blockGeometry, buildElkGraph, chainDepth, genericRows, LARGE_GRAPH, nodeId, WRAP_DEPTH } from '../src/layout/buildElkGraph';
import { extractLayout } from '../src/layout/extract';
import { approxMeasure, G } from '../src/layout/geometry';
import type { LevelView } from '../src/model/types';
import type { DiagramLayout } from '../src/layout/types';

async function layout(lv: LevelView, showGlue = true): Promise<DiagramLayout> {
  const b = buildElkGraph(lv, { showGlue }, approxMeasure);
  const laid = await new ELK().layout(b.graph);
  return extractLayout(lv, b, laid, approxMeasure);
}

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const result = elaborate(parseExamples());

describe('layout of the example levels', () => {
  for (const path of Object.keys(result.levels)) {
    it(path, async () => {
      const lv = result.levels[path];
      const d = await layout(lv);
      // every block and pin is placed
      expect(d.nodes.filter((n) => n.kind !== 'pin').length).toBe(lv.blocks.length);
      expect(d.nodes.filter((n) => n.kind === 'pin').length).toBe(lv.ports.length);
      // nodes do not overlap
      for (let i = 0; i < d.nodes.length; i++)
        for (let j = i + 1; j < d.nodes.length; j++) expect(overlap(d.nodes[i], d.nodes[j]), `${d.nodes[i].id} / ${d.nodes[j].id}`).toBe(false);
      // input pins left of everything else, output pins right
      const blocks = d.nodes.filter((n) => n.kind !== 'pin');
      if (blocks.length) {
        const minX = Math.min(...blocks.map((n) => n.x));
        const maxX = Math.max(...blocks.map((n) => n.x + n.w));
        for (const n of d.nodes.filter((x) => x.kind === 'pin')) {
          if (n.dir === 'in') expect(n.x + n.w).toBeLessThanOrEqual(minX);
          if (n.dir === 'out') expect(n.x).toBeGreaterThanOrEqual(maxX);
        }
      }
      // ports sit on the node border on the side given by their direction
      for (const p of d.ports) {
        const n = d.nodes.find((x) => x.id === p.nodeId)!;
        expect(Math.abs(p.x - (p.side === 'W' ? n.x - G.portSize : n.x + n.w + G.portSize))).toBeLessThan(0.5);
        expect(p.y).toBeGreaterThan(n.y);
        expect(p.y).toBeLessThan(n.y + n.h);
        if (n.kind === 'block') expect(p.side).toBe(p.dir === 'in' ? 'W' : 'E');
      }
      // every edge starts and ends on a port of its net
      const portsAt = (x: number, y: number) => d.ports.filter((p) => Math.abs(p.x - x) < 0.5 && Math.abs(p.y - y) < 0.5);
      for (const e of d.edges) {
        const first = e.paths[0][0];
        const last = e.paths[e.paths.length - 1].at(-1)!;
        for (const [x, y] of [first, last]) expect(portsAt(x, y).some((p) => p.nets.includes(e.net)), `${e.id} @${x},${y}`).toBe(true);
      }
      // generate frames contain their blocks
      for (const n of blocks.filter((b) => b.frameId)) {
        const f = d.frames.find((x) => x.id === n.frameId)!;
        expect(n.x).toBeGreaterThanOrEqual(f.x);
        expect(n.y).toBeGreaterThanOrEqual(f.y);
        expect(n.x + n.w).toBeLessThanOrEqual(f.x + f.w);
        expect(n.y + n.h).toBeLessThanOrEqual(f.y + f.h);
      }
    });
  }

  it('shows the for-generate badge and net labels with widths', async () => {
    const d = await layout(result.levels['top_soc/u_stream']);
    expect(d.frames[0]).toMatchObject({ id: 'g_taps', badge: '×4' });
    const din = d.ports.find((p) => p.nodeId === nodeId.block('g_taps.u_tap') && p.name === 'din')!;
    expect(din.label).toMatchObject({ text: 'tap_data(i)', width: '[7:0]' });
    const top = await layout(result.levels['top_soc']);
    const open = top.ports.find((p) => p.nodeId === nodeId.block('u_uart') && p.name === 'rx_break')!;
    expect(open.tie?.kind).toBe('open');
    expect(open.label?.text).toBe('open');
  });

  it('hides glue logic on request', async () => {
    const lv = result.levels['top_soc'];
    const d = await layout(lv, false);
    expect(d.nodes.some((n) => n.kind === 'glue')).toBe(false);
    expect(d.edges.every((e) => !e.id.includes('glue'))).toBe(true);
  });

  it('reserves rows for generic values and keeps ports inside the block', async () => {
    const lv = result.levels['top_soc'];
    const withSet = lv.blocks.find((b) => b.kind === 'instance' && b.generics.some((g) => !g.isDefault))!;
    expect(withSet).toBeDefined();
    const height = (mode: 'off' | 'changed' | 'all') => blockGeometry(withSet, approxMeasure, mode).h;
    expect(genericRows(withSet, 'off')).toEqual([]);
    expect(genericRows(withSet, 'changed').every((r) => !r.isDefault)).toBe(true);
    expect(genericRows(withSet, 'all').length).toBe(withSet.generics.length);
    expect(height('changed')).toBeGreaterThan(height('off'));
    expect(height('all')).toBeGreaterThanOrEqual(height('changed'));
    // glue never shows generics
    const glue = lv.blocks.find((b) => b.kind === 'glue')!;
    expect(genericRows(glue, 'all')).toEqual([]);

    const b = buildElkGraph(lv, { showGlue: true, generics: 'all' }, approxMeasure);
    const d = extractLayout(lv, b, await new ELK().layout(b.graph), approxMeasure);
    const node = d.nodes.find((n) => n.ref === withSet.id)!;
    const g = blockGeometry(withSet, approxMeasure, 'all');
    for (const p of d.ports.filter((x) => x.nodeId === node.id)) {
      expect(p.y).toBeGreaterThan(node.y + g.portsTop);
      expect(p.y).toBeLessThan(node.y + node.h);
    }
  });
});

describe('large level', () => {
  it('lays out 200 instances / 2000 nets', async () => {
    const lv = new Elaborator(parseSources(syntheticProject())).run().levels['big_top'];
    const b = buildElkGraph(lv, { showGlue: true }, approxMeasure);
    expect(b.graph.children!.length).toBeGreaterThan(LARGE_GRAPH);
    expect(b.graph.layoutOptions!['elk.layered.considerModelOrder.strategy']).toBe('NONE');
    const t0 = performance.now();
    const laid = await new ELK().layout(b.graph);
    const d = extractLayout(lv, b, laid, approxMeasure);
    const ms = performance.now() - t0;
    expect(d.nodes.length).toBe(202);
    expect(d.edges.length).toBeGreaterThanOrEqual(2000);
    console.log(`large layout: ${ms.toFixed(0)} ms, ${d.edges.length} edges`);
    expect(ms).toBeLessThan(20000);
    // the synthetic top is a 200-deep chain: it must wrap into rows instead of one endless strip
    expect(b.graph.layoutOptions!['elk.layered.wrapping.strategy']).toBe('MULTI_EDGE');
    expect(d.width / d.height).toBeLessThan(4);
  }, 60000);
  it('does not wrap the shallow example levels', () => {
    for (const lv of Object.values(result.levels)) {
      const b = buildElkGraph(lv, { showGlue: true }, approxMeasure);
      expect(chainDepth(b.graph.edges!)).toBeLessThanOrEqual(WRAP_DEPTH);
      expect(b.graph.layoutOptions!['elk.layered.wrapping.strategy']).toBeUndefined();
    }
  });
});
