import { describe, expect, it } from 'vitest';
import { Elaborator, elaborate, BOUNDARY } from '../src/elaborate';
import { parseSources } from '../src/frontends';
import { parseExamples } from './helpers';
import type { BlockNode, HierarchyNode, LevelView } from '../src/model/types';

const result = elaborate(parseExamples());
const lv = (path: string): LevelView => {
  const l = result.levels[path];
  if (!l) throw new Error(`no level ${path}`);
  return l;
};
const block = (l: LevelView, id: string): BlockNode => {
  const b = l.blocks.find((x) => x.id === id);
  if (!b) throw new Error(`no block ${id}`);
  return b;
};
const port = (b: { ports: BlockNode['ports'] }, name: string) => {
  const p = b.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return p;
};
const node = (path: string): HierarchyNode => {
  const find = (n: HierarchyNode): HierarchyNode | undefined => (n.path === path ? n : n.children.map(find).find(Boolean));
  const n = find(result.hierarchy!);
  if (!n) throw new Error(`no node ${path}`);
  return n;
};
const codes = () => result.design.diagnostics.map((d) => d.code);

describe('examples: index and top detection', () => {
  it('indexes all entities and packages', () => {
    expect(Object.keys(result.design.entities).sort()).toEqual([
      'axil_regs', 'clk_rst_gen', 'fir_tap', 'stream_path', 'top_soc', 'uart_core', 'uart_rx', 'uart_tx',
    ]);
    const pkg = result.design.packages['soc_pkg'];
    expect(pkg.constants.find((c) => c.name === 'BAUD')?.value).toBe(115200);
    expect(pkg.constants.find((c) => c.name === 'VERSION')?.value).toBe(0x102); // deferred constant
  });

  it('detects the top entity', () => {
    expect(result.design.tops).toEqual(['top_soc']);
    expect(result.hierarchy?.entity).toBe('top_soc');
  });
});

describe('examples: hierarchy', () => {
  it('builds a 3-level instance tree with black boxes', () => {
    const top = result.hierarchy!;
    expect(top.children.map((c) => `${c.instLabel}:${c.entity}${c.isBlackBox ? '[bb]' : ''}`)).toEqual([
      'u_clk_rst:clk_rst_gen',
      'u_regs:axil_regs',
      'u_stream:stream_path',
      'u_uart:uart_core',
      'u_ila:ila_0[bb]',
    ]);
    expect(node('top_soc/u_clk_rst/u_mmcm').isBlackBox).toBe(true);
    expect(node('top_soc/u_uart').children.map((c) => c.entity)).toEqual(['uart_tx', 'uart_rx']);
  });

  it('propagates generic values (named, positional, defaults, package constants, clog2)', () => {
    expect(node('top_soc/u_clk_rst').generics).toEqual([{ name: 'G_SIM', text: 'G_SIM', value: false, isDefault: false }]);
    const uart = node('top_soc/u_uart').generics;
    expect(uart[0]).toMatchObject({ name: 'G_CLK_HZ', text: 'CLK_FREQ_HZ', value: 100_000_000, isDefault: false });
    expect(uart[1]).toMatchObject({ name: 'G_BAUD', text: 'BAUD', value: 115_200, isDefault: true });
    expect(node('top_soc/u_uart/u_rx').generics[0]).toMatchObject({ name: 'G_OVERSAMPLE', value: 16, isDefault: false });
    const tap = node('top_soc/u_stream/g_taps/u_tap');
    expect(tap.replication).toBe(4);
    expect(tap.generics.map((g) => [g.name, g.value])).toEqual([
      ['G_DATA_W', 8],
      ['G_COEF_W', 8],
      ['G_ACC_W', 18], // 8 + 8 + clog2(4)
    ]);
  });
});

describe('examples: level views', () => {
  const top = lv('top_soc');

  it('resolves bus widths from package constants and generics', () => {
    expect(port({ ports: top.ports }, 's_axi_wdata').widthLabel).toBe('[31:0]');
    expect(port({ ports: top.ports }, 's_axi_wstrb').widthLabel).toBe('[3:0]');
    expect(port({ ports: top.ports }, 'led').widthLabel).toBe('[3:0]');
    expect(port(block(top, 'u_regs'), 's_axi_awaddr').widthLabel).toBe('[5:0]');
    expect(port(block(top, 'u_regs'), 's_axi_rdata').widthLabel).toBe('[31:0]'); // via subtype axil_data_t
    expect(port(block(lv('top_soc/u_stream'), 'g_taps.u_tap'), 'acc_in').widthLabel).toBe('[17:0]');
    expect(port({ ports: top.ports }, 'sys_clk_p').isBus).toBe(false);
    expect(top.nets.find((n) => n.id === 'coefs')?.isBus).toBe(true);
  });

  it('connects positional associations in declaration order', () => {
    const b = block(top, 'u_clk_rst');
    expect(b.ports.map((p) => [p.name, p.nets])).toEqual([
      ['clk_in_p', ['sys_clk_p']],
      ['clk_in_n', ['sys_clk_n']],
      ['ext_rst_n', ['ext_rst_n']],
      ['clk_sys', ['clk_sys']],
      ['rst_sys', ['rst_sys']],
      ['rst_sys_n', ['rst_sys_n']],
      ['locked', ['mmcm_locked']],
    ]);
  });

  it('marks open, constant and unassociated ports', () => {
    expect(port(block(top, 'u_uart'), 'rx_break').tie).toEqual({ kind: 'open', text: 'open' });
    expect(port(block(top, 'u_regs'), 'test_mode').tie).toEqual({ kind: 'constant', text: "'0'" });
    expect(port(block(top, 'u_ila'), 'probe2').tie).toEqual({ kind: 'constant', text: "(others => '0')" });
    expect(port(block(top, 'u_stream'), 'bypass').tie).toEqual({ kind: 'unconnected', text: "'0'" });
  });

  it('extracts base signals of slices, fields and conversions', () => {
    const ila = block(top, 'u_ila');
    expect(port(ila, 'probe0')).toMatchObject({ nets: ['rx_tdata'], actuals: ['rx_tdata(7 downto 0)'] });
    expect(port(ila, 'probe1')).toMatchObject({ nets: ['rx_tvalid'], actuals: ['rx_tvalid'] });
    const regs = block(top, 'u_regs');
    expect(port(regs, 'status_busy').nets).toEqual(['uart_status']);
    expect(port(regs, 'sample_count')).toMatchObject({ nets: ['sample_count'], actuals: ['std_logic_vector(sample_count)'] });
  });

  it('builds nets with drivers and loads', () => {
    const clk = top.nets.find((n) => n.id === 'clk_sys')!;
    expect(clk.isClock).toBe(true);
    expect(clk.connections.filter((c) => c.role === 'driver').map((c) => c.block)).toEqual(['u_clk_rst']);
    expect(clk.connections.filter((c) => c.role === 'load').map((c) => c.block)).toEqual([
      'u_regs', 'u_stream', 'u_uart', 'u_ila', 'glue:p_heartbeat',
    ]);
    const txd = top.nets.find((n) => n.id === 'uart_txd')!;
    expect(txd.connections).toEqual([
      { block: BOUNDARY, port: 'uart_txd', role: 'load', expr: 'uart_txd', partial: false },
      { block: 'u_uart', port: 'txd', role: 'driver', expr: 'uart_txd', partial: false },
    ]);
    expect(top.nets.find((n) => n.id === 'rst_sys_n')?.isReset).toBe(true);
  });

  it('turns processes and concurrent assignments into glue blocks', () => {
    const hb = block(top, 'glue:p_heartbeat');
    expect(hb.kind).toBe('glue');
    expect(hb.clocks).toEqual(['clk_sys']);
    expect(hb.ports.map((p) => [p.name, p.dir])).toEqual([
      ['heartbeat_cnt', 'out'],
      ['clk_sys', 'in'],
      ['rst_sys', 'in'],
    ]);
    const mux = top.blocks.find((b) => b.kind === 'glue' && b.text?.startsWith('tx_tdata'))!;
    expect(mux.ports.map((p) => p.name)).toEqual(['tx_tdata', 'rx_tdata', 'ctrl_loopback', 'fir_tdata']);
  });

  it('draws generate frames with replication count and activity', () => {
    const s = lv('top_soc/u_stream');
    expect(s.frames).toEqual([expect.objectContaining({ id: 'g_taps', genKind: 'for', count: 4 })]);
    expect(block(s, 'g_taps.u_tap').frameId).toBe('g_taps');
    expect(block(s, 'g_taps.u_tap').hasChildren).toBe(true);
    const c = lv('top_soc/u_clk_rst');
    expect(c.frames.map((f) => [f.id, f.branch, !!f.inactive])).toEqual([
      ['g_sim', 'G_SIM', true],
      ['g_hw', 'not G_SIM', false],
    ]);
    // generate-local signal
    expect(c.nets.find((n) => n.id === 'g_hw.stretch_cnt')?.widthLabel).toBe('[9:0]');
  });

  it('marks black boxes and child availability', () => {
    expect(block(top, 'u_ila')).toMatchObject({ isBlackBox: true, hasChildren: false });
    expect(block(top, 'u_regs')).toMatchObject({ isBlackBox: false, hasChildren: true, childPath: 'top_soc/u_regs' });
    expect(port(block(lv('top_soc/u_clk_rst'), 'u_mmcm'), 'clk_out1').isClock).toBe(true);
  });
});

describe('examples: diagnostics', () => {
  it('reports configuration, black boxes, component mismatch and unused signals', () => {
    expect(codes()).toContain('configuration');
    expect(codes()).toContain('component-mismatch');
    expect(codes()).toContain('unused-signal');
    const bb = result.design.diagnostics.filter((d) => d.code === 'entity-not-found').map((d) => d.loc?.file);
    expect(bb.sort()).toEqual(['clk_rst/clk_rst_gen.vhd', 'top/top_soc.vhd']);
    const mm = result.design.diagnostics.find((d) => d.code === 'component-mismatch')!;
    expect(mm.message).toContain("'bypass'");
    expect(mm.loc).toMatchObject({ file: 'top/top_soc.vhd', line: 63 });
  });

  it('does not report multiple drivers for partial or mutually exclusive assignments', () => {
    expect(codes()).not.toContain('multiple-drivers');
    expect(codes()).not.toContain('undriven-signal');
    expect(result.design.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
});

describe('synthetic designs', () => {
  const run = (files: Record<string, string>, top?: string) =>
    new Elaborator(parseSources(Object.entries(files).map(([path, text]) => ({ path, text })))).run(top);

  it('finds analysis problems', () => {
    const r = run({
      'a.vhd': `
entity leaf is port (i : in bit; o : out bit); end;
architecture rtl of leaf is begin o <= i; end;
entity top is port (x : in bit; y : out bit; z : out bit); end;
architecture rtl of top is
  signal s, t, u : bit;
begin
  u1 : entity work.leaf port map (i => open, o => s);
  u2 : entity work.leaf port map (i => t, o => s);
  y <= s;
end;`,
    });
    const msgs = r.design.diagnostics.map((d) => `${d.code}:${d.message}`);
    expect(msgs.some((m) => m.startsWith('open-input') && m.includes("'i' of 'u1'"))).toBe(true);
    expect(msgs.some((m) => m.startsWith('multiple-drivers') && m.includes("'s'"))).toBe(true);
    expect(msgs.some((m) => m.startsWith('undriven-signal') && m.includes("signal 't'"))).toBe(true);
    expect(msgs.some((m) => m.startsWith('undriven-signal') && m.includes("output port 'z'"))).toBe(true);
    expect(msgs.some((m) => m.startsWith('unused-signal') && m.includes("'u'"))).toBe(true);
  });

  it('lists several top candidates and lets the caller choose', () => {
    const e = new Elaborator(
      parseSources([
        { path: 'x.vhd', text: 'entity a is port (p : in bit); end; architecture r of a is begin end;' },
        { path: 'y.vhd', text: 'entity b is port (p : in bit); end; architecture r of b is begin end;' },
        { path: 'tb.vhd', text: 'entity tb_a is end; architecture s of tb_a is begin dut : entity work.a port map (p => open); end;' },
      ]),
    );
    expect(e.topCandidates()).toEqual(['b', 'tb_a']);
    expect(e.buildHierarchy('b')?.entity).toBe('b');
  });

  it('applies configuration bindings and selects architectures', () => {
    const r = run({
      'a.vhd': `
entity impl is port (p : in bit); end;
architecture slow of impl is begin end;
architecture fast of impl is begin end;
entity top is end;
architecture rtl of top is
  component comp port (p : in bit); end component;
  signal s : bit;
  for u1 : comp use entity work.impl(slow);
begin
  u1 : comp port map (p => s);
  u2 : entity work.impl port map (p => s);
end;`,
    });
    const [u1, u2] = r.hierarchy!.children;
    expect([u1.entity, u1.arch, u1.isBlackBox]).toEqual(['impl', 'slow', false]);
    expect([u2.entity, u2.arch]).toEqual(['impl', 'fast']); // last analyzed
    expect(r.design.diagnostics.some((d) => d.code === 'multiple-architectures')).toBe(true);
  });

  it('infers ports of undeclared black boxes and keeps unresolved widths as text', () => {
    const r = run({
      'a.vhd': `
entity top is generic (W : natural); port (d : in bit_vector(W-1 downto 0)); end;
architecture rtl of top is
begin
  u_ip : mystery_ip generic map (N => 3) port map (a => d, b => open);
end;`,
    });
    const top = r.levels['top'];
    expect(top.ports[0].widthLabel).toBe('[W-1:0]');
    const ip = top.blocks[0];
    expect(ip).toMatchObject({ isBlackBox: true, entity: 'mystery_ip' });
    expect(ip.ports.map((p) => p.name)).toEqual(['a', 'b']);
    expect(ip.generics).toEqual([{ name: 'N', text: '3', value: 3, isDefault: false }]);
    expect(r.design.diagnostics.find((d) => d.code === 'entity-not-found')?.loc?.line).toBe(5);
  });

  it('evaluates if/case generate selection', () => {
    const r = run({
      'a.vhd': `
entity top is generic (MODE : natural := 2); end;
architecture rtl of top is
  signal a, b : bit;
begin
  g : case MODE generate
    when 1 => a <= b;
    when 2 | 3 => b <= a;
    when others => a <= '0';
  end generate;
end;`,
    });
    expect(r.levels['top'].frames.map((f) => [f.id, !!f.inactive])).toEqual([
      ['g#0', true],
      ['g#1', false],
      ['g#2', true],
    ]);
  });

  it('stops infinite recursion', () => {
    const r = run({
      'a.vhd': `entity rec is end; architecture r of rec is begin u : entity work.rec; end;
entity top is end; architecture r of top is begin u : entity work.rec; end;`,
    }, 'top');
    expect(r.design.diagnostics.some((d) => d.code === 'recursion-limit')).toBe(true);
  });
});
