import { describe, expect, it } from 'vitest';
import { parseSources, type SourceFile } from '../src/frontends';
import { Elaborator } from '../src/elaborate';

/** ~50 files, one level with 200 instances and 2000+ nets */
export function syntheticProject(cells = 49, instances = 200, netsPerInst = 20): SourceFile[] {
  const files: SourceFile[] = [];
  for (let c = 0; c < cells; c++) {
    const ports = Array.from({ length: netsPerInst }, (_, i) =>
      i < netsPerInst / 2 ? `    i${i} : in  std_logic_vector(W-1 downto 0);` : `    o${i} : out std_logic_vector(W-1 downto 0);`,
    );
    files.push({
      path: `cells/cell${c}.vhd`,
      text: `library ieee;
use ieee.std_logic_1164.all;
entity cell${c} is
  generic (W : natural := 8);
  port (
    clk : in std_logic;
${ports.join('\n')}
    rdy : out std_logic
  );
end entity;
architecture rtl of cell${c} is
  signal r : std_logic_vector(W-1 downto 0);
begin
  p : process (clk) begin
    if rising_edge(clk) then r <= i0; end if;
  end process;
${ports.filter((p) => p.includes(' o')).map((p) => `  ${p.trim().split(' ')[0]} <= r;`).join('\n')}
  rdy <= '1';
end architecture;
`,
    });
  }
  const sig: string[] = [];
  const inst: string[] = [];
  for (let k = 0; k < instances; k++) {
    const maps = ['clk => clk'];
    for (let i = 0; i < netsPerInst; i++) {
      const name = `n_${k}_${i}`;
      if (i >= netsPerInst / 2) sig.push(`  signal ${name} : std_logic_vector(15 downto 0);`);
      // inputs come from the previous instance's outputs
      const src = i < netsPerInst / 2 ? (k > 0 ? `n_${k - 1}_${i + netsPerInst / 2}` : `din`) : name;
      maps.push(`${i < netsPerInst / 2 ? 'i' : 'o'}${i} => ${src}`);
    }
    maps.push('rdy => open');
    inst.push(`  u${k} : entity work.cell${k % cells} generic map (W => 16) port map (${maps.join(', ')});`);
  }
  files.push({
    path: 'top.vhd',
    text: `library ieee;
use ieee.std_logic_1164.all;
entity big_top is port (clk : in std_logic; din : in std_logic_vector(15 downto 0)); end;
architecture rtl of big_top is
${sig.join('\n')}
begin
${inst.join('\n')}
end architecture;
`,
  });
  return files;
}

describe('performance', () => {
  it('parses and elaborates ~50 files / 200 instances / 2000 nets quickly', () => {
    const files = syntheticProject();
    const t0 = performance.now();
    const results = parseSources(files);
    const t1 = performance.now();
    const elab = new Elaborator(results);
    const r = elab.run();
    const t2 = performance.now();
    const top = r.levels['big_top'];
    expect(files.length).toBe(50);
    expect(top.blocks.filter((b) => b.kind === 'instance').length).toBe(200);
    expect(top.nets.length).toBeGreaterThanOrEqual(2000);
    expect(top.nets.reduce((n, x) => n + x.connections.length, 0)).toBeGreaterThanOrEqual(4000);
    // generous bound for slow CI machines; typical is well below 1 s
    expect(t2 - t0).toBeLessThan(5000);
    console.log(`perf: parse ${(t1 - t0).toFixed(0)} ms, elaborate ${(t2 - t1).toFixed(0)} ms, ${Object.keys(r.levels).length} levels`);
  });
});
