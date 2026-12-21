import { describe, expect, it } from 'vitest';
import { arch, entity, parse } from './helpers';
import type { GenerateStmt, InstanceStmt, PackageUnit, ProcessStmt, AssignStmt } from '../src/model/types';

const ENTITY = `
library ieee;
use ieee.std_logic_1164.all, ieee.numeric_std.all;
use work.my_pkg.all;

-- A small FIFO
ENTITY Fifo IS
  GENERIC (
    DEPTH  : positive := 16;       -- number of words
    WIDTH  : natural  := DATA_W    -- word width
  );
  PORT (
    clk, rst_n : IN  std_logic;    -- clock and reset
    din        : in  std_logic_vector(WIDTH-1 downto 0);
    dout       : out std_logic_vector(WIDTH-1 downto 0);
    level      : buffer integer range 0 to DEPTH;
    sda        : inout std_logic;
    full       : out std_logic     -- last port, no semicolon
  );
END ENTITY Fifo;
`;

describe('entity', () => {
  const r = parse(ENTITY);
  const e = entity(r);

  it('parses name, context and header comment', () => {
    expect(r.diagnostics).toEqual([]);
    expect(e.name).toBe('Fifo');
    expect(e.context.libraries).toEqual(['ieee']);
    expect(e.context.uses).toEqual(['ieee.std_logic_1164.all', 'ieee.numeric_std.all', 'work.my_pkg.all']);
    expect(e.comment).toBe('A small FIFO');
  });

  it('parses generics with defaults and comments', () => {
    expect(e.generics.map((g) => [g.name, g.type.base, g.default, g.comment])).toEqual([
      ['DEPTH', 'positive', '16', 'number of words'],
      ['WIDTH', 'natural', 'DATA_W', 'word width'],
    ]);
  });

  it('parses ports: multi-name declarations, directions, types, ranges, comments, locations', () => {
    expect(e.ports.map((p) => [p.name, p.dir, p.type.text])).toEqual([
      ['clk', 'in', 'std_logic'],
      ['rst_n', 'in', 'std_logic'],
      ['din', 'in', 'std_logic_vector(WIDTH-1 downto 0)'],
      ['dout', 'out', 'std_logic_vector(WIDTH-1 downto 0)'],
      ['level', 'buffer', 'integer range 0 to DEPTH'],
      ['sda', 'inout', 'std_logic'],
      ['full', 'out', 'std_logic'],
    ]);
    expect(e.ports[0].comment).toBe('clock and reset');
    expect(e.ports[1].comment).toBe('clock and reset');
    expect(e.ports[6].comment).toBe('last port, no semicolon');
    expect(e.ports[2].comment).toBeUndefined();
    expect(e.ports[2].type.range).toEqual({ left: 'WIDTH-1', right: '0', dir: 'downto' });
    expect(e.ports[4].type.range).toEqual({ left: '0', right: 'DEPTH', dir: 'to' });
    expect(e.ports[2].loc).toEqual({ file: 'test.vhd', line: 14, col: 5 });
  });
});

const ARCH = `
architecture rtl of top is
  type state_t is (IDLE, RUN, DONE);
  type rec_t is record
    valid : std_logic;
    data  : std_logic_vector(7 downto 0);
  end record;
  type mem_t is array (0 to 15) of std_logic_vector(7 downto 0);
  subtype word_t is std_logic_vector(31 downto 0);
  constant N : natural := 4;
  signal a, b : std_logic_vector(7 downto 0) := (others => '0'); -- two buses
  signal st   : state_t;
  signal r    : rec_t;
  alias a_lo is a(3 downto 0);

  component sub
    generic (W : natural := 8);
    port (x : in std_logic_vector(W-1 downto 0); y : out std_logic);
  end component;

  function f (v : std_logic_vector) return std_logic is
    variable acc : std_logic := '0';
    function inner (q : std_logic) return std_logic is
    begin
      return not q;
    end function;
  begin
    for i in v'range loop
      if v(i) = '1' then acc := inner(acc); end if;
    end loop;
    case acc is when '1' => null; when others => null; end case;
    return acc;
  end function f;
  procedure p (signal s : out std_logic);
begin
  u_named : sub generic map (W => 8) port map (x => a, y => open);
  u_comp  : component sub port map (x => b(7 downto 0), y => r.valid);
  u_pos   : sub generic map (4) port map (a(3 downto 0), b(0));
  u_ent   : entity work.leaf(rtl) port map (clk => clk, d => std_logic_vector(unsigned(a) + 1), q => open);
  u_ent2  : entity lib2.leaf port map (clk, '0', x"00");
  u_cfg   : configuration work.leaf_cfg port map (clk => clk);
  u_const : sub port map (x => (others => '1'), y => mem(2)(0));
  u_part  : sub port map (x(3 downto 0) => a(3 downto 0), x(7 downto 4) => "0000", y => b(1));
end architecture;
`;

describe('architecture declarations and instances', () => {
  const r = parse(ARCH);
  const a = arch(r);

  it('parses without diagnostics', () => {
    expect(r.diagnostics).toEqual([]);
    expect(a.name).toBe('rtl');
    expect(a.entity).toBe('top');
  });

  it('collects types, constants, signals, aliases and components', () => {
    expect(a.decls.types.map((t) => [t.name, t.kind])).toEqual([
      ['state_t', 'enum'],
      ['rec_t', 'record'],
      ['mem_t', 'array'],
      ['word_t', 'subtype'],
    ]);
    expect(a.decls.types[1].fields!.map((f) => f.name)).toEqual(['valid', 'data']);
    expect(a.decls.types[2].range).toEqual({ left: '0', right: '15', dir: 'to' });
    expect(a.decls.types[3].type!.range).toEqual({ left: '31', right: '0', dir: 'downto' });
    expect(a.decls.objects.map((o) => [o.name, o.kind])).toEqual([
      ['N', 'constant'],
      ['a', 'signal'],
      ['b', 'signal'],
      ['st', 'signal'],
      ['r', 'signal'],
      ['a_lo', 'alias'],
    ]);
    expect(a.decls.objects[1].comment).toBe('two buses');
    expect(a.decls.objects[1].value).toBe("(others => '0')");
    expect(a.decls.components[0]).toMatchObject({ name: 'sub' });
    expect(a.decls.components[0].ports.map((p) => p.name)).toEqual(['x', 'y']);
  });

  it('skips subprogram bodies with nested constructs', () => {
    expect(a.body.map((s) => (s as InstanceStmt).label)).toEqual([
      'u_named', 'u_comp', 'u_pos', 'u_ent', 'u_ent2', 'u_cfg', 'u_const', 'u_part',
    ]);
  });

  it('parses instantiation targets', () => {
    const t = (i: number) => (a.body[i] as InstanceStmt).target;
    expect(t(0)).toEqual({ kind: 'component', name: 'sub', lib: undefined, arch: undefined });
    expect(t(1)).toMatchObject({ kind: 'component', name: 'sub' });
    expect(t(3)).toEqual({ kind: 'entity', name: 'leaf', lib: 'work', arch: 'rtl' });
    expect(t(4)).toEqual({ kind: 'entity', name: 'leaf', lib: 'lib2', arch: undefined });
    expect(t(5)).toMatchObject({ kind: 'configuration', name: 'leaf_cfg', lib: 'work' });
  });

  it('parses named and positional associations', () => {
    const named = a.body[0] as InstanceStmt;
    expect(named.genericMap.map((g) => [g.formal, g.actual.text])).toEqual([['W', '8']]);
    expect(named.portMap.map((p) => [p.formal, p.actual.text, p.actual.kind])).toEqual([
      ['x', 'a', 'signal'],
      ['y', 'open', 'open'],
    ]);
    const pos = a.body[2] as InstanceStmt;
    expect(pos.genericMap.map((g) => [g.formal, g.actual.text])).toEqual([[undefined, '4']]);
    expect(pos.portMap.map((p) => [p.formal, p.actual.text, p.actual.kind])).toEqual([
      [undefined, 'a(3 downto 0)', 'slice'],
      [undefined, 'b(0)', 'index'],
    ]);
  });

  it('classifies actual expressions and extracts base names', () => {
    const acts = (i: number) => (a.body[i] as InstanceStmt).portMap.map((p) => [p.actual.kind, p.actual.names]);
    expect(acts(1)).toEqual([
      ['slice', ['b']],
      ['field', ['r']],
    ]);
    expect(acts(3)).toEqual([
      ['signal', ['clk']],
      ['conversion', ['a']],
      ['open', []],
    ]);
    expect(acts(4)).toEqual([
      ['signal', ['clk']],
      ['constant', []],
      ['constant', []],
    ]);
    expect(acts(6)).toEqual([
      ['constant', []],
      ['index', ['mem']],
    ]);
  });

  it('records partial formals', () => {
    const p = (a.body[7] as InstanceStmt).portMap;
    expect(p.map((x) => [x.formal, x.formalBase, x.formalPartial])).toEqual([
      ['x(3 downto 0)', 'x', true],
      ['x(7 downto 4)', 'x', true],
      ['y', 'y', false],
    ]);
  });
});

describe('generate statements', () => {
  const r = parse(`
architecture a of e is
begin
  g_for : for i in 0 to N-1 generate
    signal t : std_logic;
  begin
    u : leaf port map (d => x(i), q => t);
    g_in : for j in 1 downto 0 generate
      u2 : leaf port map (d => t, q => open);
    end generate;
  end generate g_for;

  g_if : if MODE = 1 generate
    y <= a;
  elsif MODE = 2 generate
    y <= b;
  else generate
    y <= '0';
  end generate g_if;

  g_alt : if fast: USE_FAST generate
    u_f : leaf port map (d => a, q => y2);
  end fast;
  else slow: generate
    u_s : leaf port map (d => b, q => y2);
  end slow;
  end generate;

  g_case : case SEL generate
    when c0: 0 =>
      z <= a;
    when 1 | 2 =>
      z <= b;
    when others =>
      z <= '0';
  end generate g_case;

  blk : block
    signal q : std_logic;
  begin
    q <= a;
  end block blk;

  last <= a;
end architecture;
`);
  const body = arch(r).body;

  it('parses without diagnostics', () => expect(r.diagnostics).toEqual([]));

  it('parses for-generate with declarations and nesting', () => {
    const g = body[0] as GenerateStmt;
    expect(g).toMatchObject({ genKind: 'for', label: 'g_for', loopVar: 'i', header: 'for i in 0 to N-1' });
    expect(g.range).toEqual({ left: '0', right: 'N-1', dir: 'to' });
    expect(g.branches[0].decls.objects.map((o) => o.name)).toEqual(['t']);
    expect(g.branches[0].body.map((s) => s.kind)).toEqual(['instance', 'generate']);
    expect((g.branches[0].body[1] as GenerateStmt).range).toEqual({ left: '1', right: '0', dir: 'downto' });
  });

  it('parses if/elsif/else generate including VHDL-2008 alternative labels', () => {
    const g = body[1] as GenerateStmt;
    expect(g.genKind).toBe('if');
    expect(g.branches.map((b) => b.condition)).toEqual(['MODE = 1', 'MODE = 2', undefined]);
    const alt = body[2] as GenerateStmt;
    expect(alt.branches.map((b) => [b.label, b.condition, b.body.length])).toEqual([
      ['fast', 'USE_FAST', 1],
      ['slow', undefined, 1],
    ]);
  });

  it('parses case-generate', () => {
    const g = body[3] as GenerateStmt;
    expect(g.genKind).toBe('case');
    expect(g.selector).toBe('SEL');
    expect(g.branches.map((b) => [b.label, b.condition])).toEqual([
      ['c0', '0'],
      [undefined, '1 | 2'],
      [undefined, 'others'],
    ]);
  });

  it('parses block statements and continues afterwards', () => {
    expect(body[4]).toMatchObject({ kind: 'generate', genKind: 'block', label: 'blk' });
    expect(body[5]).toMatchObject({ kind: 'assign', writes: ['last'] });
  });
});

describe('processes and concurrent assignments', () => {
  const r = parse(`
architecture a of e is
begin
  p_reg : process (clk, rst) is
    variable v : integer;
  begin
    if rst = '1' then
      q <= (others => '0');
      cnt(0) <= '0';
    elsif rising_edge(clk) then
      v := v + 1;
      case state is
        when IDLE => q <= d; nxt <= IDLE;
        when others => null;
      end case;
      for i in 0 to 3 loop
        arr(i) <= din(i) and en;
      end loop;
    end if;
  end process p_reg;

  process (all) begin
    if clk2'event and clk2 = '1' then o <= i; end if;
  end process;

  y  <= a when sel = '1' else b;
  with mode select
    z <= c when "00", d when others;
  bus_o(3 downto 0) <= nib;
  my_proc(a, b);
end architecture;
`);
  const body = arch(r).body;

  it('extracts reads, writes, partial writes and clocks of processes', () => {
    expect(r.diagnostics).toEqual([]);
    const p = body[0] as ProcessStmt;
    expect(p.label).toBe('p_reg');
    expect(p.sensitivity).toEqual(['clk', 'rst']);
    expect(p.writes.sort()).toEqual(['arr', 'cnt', 'nxt', 'q']);
    expect(p.partialWrites.sort()).toEqual(['arr', 'cnt']);
    expect(p.clocks).toEqual(['clk']);
    for (const n of ['rst', 'clk', 'state', 'd', 'din', 'en']) expect(p.reads).toContain(n);
    expect(p.reads).not.toContain('v');
    expect(p.reads).not.toContain('rising_edge');
    const p2 = body[1] as ProcessStmt;
    expect(p2.label).toBeUndefined();
    expect(p2.clocks).toEqual(['clk2']);
    expect(p2.sensitivity).toEqual([]);
  });

  it('parses conditional, selected, sliced and call statements', () => {
    const [, , c, s, sl, call] = body as AssignStmt[];
    expect([c.form, c.writes, c.reads]).toEqual(['conditional', ['y'], ['a', 'sel', 'b']]);
    expect([s.form, s.writes, s.reads]).toEqual(['selected', ['z'], ['mode', 'c', 'd']]);
    expect([sl.writes, sl.partialWrites]).toEqual([['bus_o'], ['bus_o']]);
    expect([call.form, call.reads]).toEqual(['call', ['a', 'b']]);
  });
});

describe('packages and configurations', () => {
  it('parses package declarations and bodies', () => {
    const r = parse(`
package p is
  constant W : natural := 8;
  constant D : natural;
  type t is record a : std_logic; end record t;
  component c port (x : in std_logic); end component;
  function f (x : natural) return natural;
end package;
package body p is
  constant D : natural := 3;
  function f (x : natural) return natural is begin return x; end function;
end package body;
`);
    expect(r.diagnostics).toEqual([]);
    const [d, b] = r.units as PackageUnit[];
    expect(d.unit).toBe('package');
    expect(d.decls.objects.map((o) => [o.name, o.value])).toEqual([
      ['W', '8'],
      ['D', undefined],
    ]);
    expect(d.decls.components.map((c) => c.name)).toEqual(['c']);
    expect(b.unit).toBe('package-body');
    expect(b.decls.objects.map((o) => [o.name, o.value])).toEqual([['D', '3']]);
  });

  it('extracts bindings from configurations and warns', () => {
    const r = parse(`
configuration cfg of top is
  for rtl
    for u1, u2 : comp use entity work.impl(fast); end for;
    for g_x
      for all : leaf use entity lib.leaf2; end for;
    end for;
  end for;
end configuration;
entity after_cfg is end;
`);
    const cfg = r.units[0];
    expect(cfg.unit).toBe('configuration');
    if (cfg.unit !== 'configuration') return;
    expect(cfg.bindings.map((b) => [b.labels, b.component, b.entity, b.lib, b.arch])).toEqual([
      [['u1', 'u2'], 'comp', 'impl', 'work', 'fast'],
      [['all'], 'leaf', 'leaf2', 'lib', undefined],
    ]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['configuration']);
    expect(r.units[1]).toMatchObject({ unit: 'entity', name: 'after_cfg' });
  });
});

describe('error tolerance', () => {
  it('skips unknown statements with file:line warnings and continues', () => {
    const r = parse(
      `entity e is port (a : in std_logic); end;
architecture a of e is
  signal s : std_logic;
  frobnicate the thing;
  signal t : std_logic;
begin
  u1 : leaf port map (a => s);
  this is not vhdl;
  u2 : leaf port map (a => t
  u3 : leaf port map (a => s);
  end process;
  u4 : leaf port map (a => t);
end architecture;
entity next_one is end;`,
      'bad.vhd',
    );
    const a = arch(r);
    expect(a.decls.objects.map((o) => o.name)).toEqual(['s', 't']);
    const labels = a.body.map((s) => (s as InstanceStmt).label);
    expect(labels).toContain('u1');
    expect(labels).toContain('u4');
    expect(r.units.map((u) => u.name)).toEqual(['e', 'a', 'next_one']);
    expect(r.diagnostics.length).toBeGreaterThanOrEqual(3);
    for (const d of r.diagnostics) {
      expect(d.loc?.file).toBe('bad.vhd');
      expect(d.loc?.line).toBeGreaterThan(0);
    }
    expect(r.diagnostics.some((d) => d.loc?.line === 4)).toBe(true);
    expect(r.diagnostics.some((d) => d.loc?.line === 8)).toBe(true);
  });

  it('accepts interface class keywords and recovers from a missing closing parenthesis', () => {
    const ok = parse('entity e is port (signal a : in std_logic; constant c : in integer); end;');
    expect(ok.diagnostics).toEqual([]);
    expect(entity(ok).ports.map((p) => p.name)).toEqual(['a', 'c']);
    const bad = parse('entity e is\n  port (a : in std_logic;\n        b : out std_logic\nend entity;\narchitecture r of e is begin end;');
    expect(entity(bad).ports.map((p) => p.name)).toEqual(['a', 'b']);
    expect(bad.units.map((u) => u.unit)).toEqual(['entity', 'architecture']);
    expect(bad.diagnostics[0]).toMatchObject({ code: 'parse-error', loc: { line: 4 } });
  });

  it('recovers from garbage at design-unit level', () => {
    const r = parse('garbage here;\nentity ok is end entity;\n@@@;\narchitecture x of ok is begin end;');
    expect(r.units.map((u) => u.unit)).toEqual(['entity', 'architecture']);
    expect(r.diagnostics.map((d) => d.loc?.line)).toEqual([1, 3]);
  });

  it('never throws on truncated input', () => {
    const src = ENTITY + ARCH;
    for (let n = 0; n < src.length; n += 37) {
      expect(() => parse(src.slice(0, n))).not.toThrow();
    }
  });
});
