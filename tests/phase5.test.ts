import { describe, expect, it } from 'vitest';
import { elaborate } from '../src/elaborate';
import { parseSources } from '../src/frontends';
import { loadDir, EXAMPLES, parseExamples } from './helpers';
import { collectProblems, problemCounts } from '../src/store/problems';
import { search, searchIndex } from '../src/store/search';
import { highlightVhdl } from '../src/parsers/vhdl/highlight';
import { csvField, hierarchyCsv, instancesCsv, netsCsv, toCsv } from '../src/export/csv';

const result = elaborate(parseExamples());

describe('problems', () => {
  const list = collectProblems(result);

  it('lists the known issues of the examples, warnings first', () => {
    const codes = list.map((p) => p.code);
    expect(codes).toEqual(
      expect.arrayContaining(['configuration', 'component-mismatch', 'entity-not-found', 'unused-signal', 'unconnected-input']),
    );
    const sev = list.map((p) => p.severity);
    expect(sev.indexOf('info')).toBeGreaterThan(sev.lastIndexOf('warning'));
    expect(problemCounts(list)).toEqual({ error: 0, warning: 2, info: 4 });
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
  });

  it('knows where each problem is drawn', () => {
    const mmcm = list.find((p) => p.code === 'entity-not-found' && p.message.includes('u_mmcm'));
    expect(mmcm?.target).toEqual({ path: 'top_soc/u_clk_rst', block: 'u_mmcm' });
    const unused = list.find((p) => p.code === 'unused-signal');
    expect(unused?.target).toEqual({ path: 'top_soc', net: 'spare_dbg' });
    expect(unused?.loc?.line).toBe(135);
    const open = list.find((p) => p.code === 'unconnected-input');
    expect(open?.target).toEqual({ path: 'top_soc', block: 'u_stream', port: 'bypass' });
    expect(list.find((p) => p.code === 'configuration')?.category).toBe('parse');
  });

  it('is cached per elaboration', () => {
    expect(collectProblems(result)).toBe(list);
  });

  it('hints at clock domain crossings', () => {
    const src = `
library ieee; use ieee.std_logic_1164.all;
entity reg_a is port (clk : in std_logic; d : in std_logic; q : out std_logic); end entity;
architecture rtl of reg_a is begin
  process (clk) begin if rising_edge(clk) then q <= d; end if; end process;
end architecture;
entity reg_b is port (clk : in std_logic; d : in std_logic; q : out std_logic); end entity;
architecture rtl of reg_b is begin
  process (clk) begin if rising_edge(clk) then q <= d; end if; end process;
end architecture;
entity sync2 is port (clk_a : in std_logic; clk_b : in std_logic; d : in std_logic; q : out std_logic); end entity;
architecture rtl of sync2 is begin q <= d; end architecture;
entity cdc_top is port (clk_a, clk_b, din : in std_logic; dout, dsync : out std_logic); end entity;
architecture rtl of cdc_top is
  signal x : std_logic;
begin
  u_a : entity work.reg_a port map (clk => clk_a, d => din, q => x);
  u_b : entity work.reg_b port map (clk => clk_b, d => x, q => dout);
  u_s : entity work.sync2 port map (clk_a => clk_a, clk_b => clk_b, d => x, q => dsync);
end architecture;`;
    const r = elaborate(parseSources([{ path: 'cdc.vhd', text: src }]));
    const cdc = collectProblems(r).filter((p) => p.code === 'cdc-hint');
    // u_b reads x in clk_b; the two-clock synchroniser u_s is taken to handle it
    expect(cdc).toHaveLength(1);
    expect(cdc[0].message).toContain("'x'");
    expect(cdc[0].message).toContain('clk_a');
    expect(cdc[0].message).toContain('clk_b');
    expect(cdc[0].target).toMatchObject({ path: 'cdc_top', block: 'u_b', net: 'x' });
    expect(cdc[0].category).toBe('cdc');
  });

  it('gives no CDC hints for a single-clock design', () => {
    expect(collectProblems(result).some((p) => p.code === 'cdc-hint')).toBe(false);
  });
});

describe('search', () => {
  const items = searchIndex(result);

  it('finds instances first for an exact name', () => {
    const { hits } = search(items, 'u_regs');
    expect(hits[0]).toMatchObject({ kind: 'instance', name: 'u_regs', target: { path: 'top_soc', block: 'u_regs' } });
  });

  it('finds entities, including black boxes', () => {
    const e = search(items, 'uart_core', { kinds: ['entity'] }).hits[0];
    expect(e.target).toEqual({ path: 'top_soc/u_uart' });
    const bb = search(items, 'clk_wiz', { kinds: ['entity'] }).hits[0];
    expect(bb).toMatchObject({ detail: 'black box', target: { path: 'top_soc/u_clk_rst', block: 'u_mmcm' } });
  });

  it('finds nets and ports on every level, the level pins once', () => {
    const { hits } = search(items, 'tvalid');
    expect(hits.some((h) => h.kind === 'net' && h.name === 'rx_tvalid' && h.where === 'top_soc')).toBe(true);
    expect(hits.some((h) => h.kind === 'port' && h.name === 'u_uart.m_axis_tvalid')).toBe(true);
    const pins = hits.filter((h) => h.name === 'm_axis_tvalid' && h.where === 'top_soc/u_uart');
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({ kind: 'port', target: { block: '@boundary', port: 'm_axis_tvalid' } });
  });

  it('matches block ports by instance.port and by wildcard', () => {
    expect(search(items, 'u_regs.s_axi_aw').hits.every((h) => h.name.startsWith('u_regs.s_axi_aw'))).toBe(true);
    expect(search(items, 'u_regs.s_axi_aw').total).toBe(3);
    const w = search(items, 's_axi_*addr', { kinds: ['port'], path: 'top_soc' });
    expect(w.hits.map((h) => h.name).sort()).toEqual(['s_axi_araddr', 's_axi_awaddr', 'u_regs.s_axi_araddr', 'u_regs.s_axi_awaddr']);
  });

  it('limits the result list and filters by level', () => {
    const all = search(items, 'clk', { limit: 5 });
    expect(all.hits).toHaveLength(5);
    expect(all.total).toBeGreaterThan(5);
    expect(search(items, 'clk', { path: 'top_soc/u_uart' }).hits.every((h) => h.where === 'top_soc/u_uart')).toBe(true);
    expect(search(items, '   ').hits).toEqual([]);
  });
});

describe('source highlighting', () => {
  const file = loadDir(EXAMPLES).find((f) => f.path === 'top/top_soc.vhd')!;
  const lines = highlightVhdl(file.text);

  it('keeps every character, line by line', () => {
    const src = file.text.replace(/\r/g, '').split('\n');
    expect(lines).toHaveLength(src.length);
    lines.forEach((l, i) => expect(l.map((s) => s.text).join('')).toBe(src[i]));
  });

  it('classifies keywords, types, numbers, strings and comments', () => {
    const l = highlightVhdl(`signal x : std_logic_vector(7 downto 0) := x"00"; -- note\n/* a\nb */ y <= '1';`);
    const cls = (line: number, text: string) => l[line].find((s) => s.text === text)?.cls;
    expect(cls(0, 'signal')).toBe('kw');
    expect(cls(0, 'downto')).toBe('kw');
    expect(cls(0, 'std_logic_vector')).toBe('type');
    expect(cls(0, '7')).toBe('num');
    expect(cls(0, 'x"00"')).toBe('str');
    expect(cls(0, '-- note')).toBe('com');
    expect(cls(1, '/* a')).toBe('com');
    expect(cls(2, 'b */')).toBe('com');
    expect(cls(2, "'1'")).toBe('str');
    expect(cls(2, 'y')).toBe('id');
  });

  it('marks attributes after a tick', () => {
    const l = highlightVhdl("if rising_edge(clk) and d'event then");
    expect(l[0].find((s) => s.text === 'event')?.cls).toBe('attr');
  });
});

describe('CSV export', () => {
  it('quotes fields with separators, quotes and line breaks', () => {
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('x\ny')).toBe('"x\ny"');
    expect(csvField(undefined)).toBe('');
    expect(toCsv([['a', 1], ['b', true]])).toBe('a,1\r\nb,true\r\n');
  });

  const rows = (csv: string) => csv.trim().split('\r\n');

  it('hierarchy: one row per instance node, generics with values', () => {
    const r = rows(hierarchyCsv(result));
    let nodes = 0;
    const walk = (n: { children: unknown[] }) => {
      nodes++;
      n.children.forEach((c) => walk(c as { children: unknown[] }));
    };
    walk(result.hierarchy!);
    expect(r).toHaveLength(nodes + 1);
    expect(r[0].split(',')[0]).toBe('path');
    expect(r.find((x) => x.startsWith('top_soc/u_regs,'))).toContain('G_ADDR_W=REG_ADDR_W (=6)');
    expect(r.find((x) => x.startsWith('top_soc/u_clk_rst/u_mmcm,'))).toContain(',yes,');
  });

  it('instances and nets: every level', () => {
    const levels = Object.values(result.levels);
    expect(rows(instancesCsv(result))).toHaveLength(1 + levels.reduce((s, l) => s + l.blocks.length, 0));
    const nets = rows(netsCsv(result));
    expect(nets).toHaveLength(1 + levels.reduce((s, l) => s + l.nets.length, 0));
    const clk = nets.find((x) => x.startsWith('top_soc,clk_sys,'))!;
    expect(clk).toContain('u_clk_rst.clk_sys');
    expect(clk).toContain(',yes,');
  });
});
