import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/parsers/vhdl/eval';

const env = (o: Record<string, number | boolean | string>) => (n: string) => o[n];

describe('constant evaluator', () => {
  it('evaluates integer arithmetic with VHDL precedence', () => {
    expect(evaluate('DATA_W-1', env({ data_w: 32 }))).toBe(31);
    expect(evaluate('2**4 - 1', env({}))).toBe(15);
    expect(evaluate('AXI_DATA_W/8-1', env({ axi_data_w: 32 }))).toBe(3);
    expect(evaluate('(-3) mod 4', env({}))).toBe(1);
    expect(evaluate('-3 mod 4', env({}))).toBe(-3); // sign binds weaker than mod in VHDL
    expect(evaluate('7 rem 4', env({}))).toBe(3);
    expect(evaluate('100_000_000 / (115_200 * 16)', env({}))).toBe(54);
    expect(evaluate('16#FF#', env({}))).toBe(255);
  });

  it('evaluates relations and booleans', () => {
    expect(evaluate('not G_SIM', env({ g_sim: false }))).toBe(true);
    expect(evaluate('N > 2 and MODE = "FAST"', env({ n: 3, mode: 'FAST' }))).toBe(true);
    expect(evaluate("SEL = '1'", env({ sel: "'1'" }))).toBe(true);
  });

  it('resolves selected names and well-known helpers', () => {
    expect(evaluate('work.soc_pkg.DATA_W * 2', env({ data_w: 8 }))).toBe(16);
    expect(evaluate('clog2(5)', env({}))).toBe(3);
    expect(evaluate('clog2(8)', env({}))).toBe(3);
    expect(evaluate('maximum(3, W)', env({ w: 9 }))).toBe(9);
  });

  it('returns undefined when unsure', () => {
    expect(evaluate('UNKNOWN - 1', env({}))).toBeUndefined();
    expect(evaluate("x'length", env({ x: 1 }))).toBeUndefined();
    expect(evaluate('my_func(3)', env({}))).toBeUndefined();
    expect(evaluate('1 +', env({}))).toBeUndefined();
    expect(evaluate('', env({}))).toBeUndefined();
  });
});
