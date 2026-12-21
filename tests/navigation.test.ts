import { describe, expect, it } from 'vitest';
import { elaborate, BOUNDARY } from '../src/elaborate';
import { parseExamples } from './helpers';
import { boundaryNets, breadcrumb, followInto, followUp, hierarchyIndex } from '../src/store/navigation';

const result = elaborate(parseExamples());
const ix = hierarchyIndex(result.hierarchy);

describe('hierarchy navigation', () => {
  it('indexes every hierarchy node with its parent', () => {
    expect(ix.nodes.get('top_soc')?.entity).toBe('top_soc');
    expect(ix.parent.get('top_soc/u_regs')).toBe('top_soc');
    expect(ix.parent.get('top_soc/u_stream/g_taps/u_tap')).toBe('top_soc/u_stream');
    expect(ix.parent.has('top_soc')).toBe(false);
  });

  it('builds a breadcrumb, generate labels included in the segment', () => {
    const c = breadcrumb(ix, 'top_soc/u_stream/g_taps/u_tap');
    expect(c.map((x) => x.label)).toEqual(['top_soc', 'u_stream', 'g_taps/u_tap']);
    expect(c.map((x) => x.path)).toEqual(['top_soc', 'top_soc/u_stream', 'top_soc/u_stream/g_taps/u_tap']);
    expect(c[2].entity).toBe('fir_tap');
  });

  it('follows a net into an instance and back up', () => {
    const top = result.levels['top_soc'];
    const clk = top.nets.find((n) => n.name === 'clk_sys')!;
    const into = followInto(result, 'top_soc', 'u_regs', 's_axi_aclk')!;
    expect(into.path).toBe('top_soc/u_regs');
    expect(into.focus).toEqual({ block: BOUNDARY, port: 's_axi_aclk' });
    expect(into.nets).toHaveLength(1);
    expect(into.nets).toEqual(boundaryNets(result.levels['top_soc/u_regs'], 's_axi_aclk'));

    const up = followUp(result, 'top_soc/u_regs', 's_axi_aclk')!;
    expect(up.path).toBe('top_soc');
    expect(up.focus).toEqual({ block: 'u_regs', port: 's_axi_aclk' });
    expect(up.nets).toEqual([clk.id]);
  });

  it('follows through a for-generate instance', () => {
    const into = followInto(result, 'top_soc/u_stream', 'g_taps.u_tap', 'din');
    expect(into?.path).toBe('top_soc/u_stream/g_taps/u_tap');
    const up = followUp(result, 'top_soc/u_stream/g_taps/u_tap', 'din');
    expect(up?.focus.block).toBe('g_taps.u_tap');
    expect(up?.nets.length).toBeGreaterThan(0);
  });

  it('returns nothing for black boxes, glue and the top level', () => {
    const bb = result.levels['top_soc/u_clk_rst'].blocks.find((b) => b.isBlackBox)!;
    expect(followInto(result, 'top_soc/u_clk_rst', bb.id, bb.ports[0].name)).toBeUndefined();
    const glue = result.levels['top_soc'].blocks.find((b) => b.kind === 'glue')!;
    expect(followInto(result, 'top_soc', glue.id, glue.ports[0].name)).toBeUndefined();
    expect(followUp(result, 'top_soc', 'sys_clk_p')).toBeUndefined();
  });
});
