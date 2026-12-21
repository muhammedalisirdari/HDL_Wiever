import { describe, expect, it } from 'vitest';
import { lex } from '../src/parsers/vhdl/lexer';

const kinds = (src: string) => lex(src).tokens.filter((t) => t.kind !== 'eof').map((t) => `${t.kind}:${t.text}`);

describe('lexer', () => {
  it('lower-cases identifiers but keeps the original text', () => {
    const [t] = lex('Data_Bus').tokens;
    expect(t).toMatchObject({ kind: 'ident', text: 'Data_Bus', lower: 'data_bus', line: 1, col: 1 });
  });

  it('collects -- and /* */ comments outside the token stream', () => {
    const r = lex('a -- trailing\n/* block\n comment */ b -- x\n-- own line\nc');
    expect(r.tokens.filter((t) => t.kind === 'ident').map((t) => t.text)).toEqual(['a', 'b', 'c']);
    expect(r.comments.map((c) => [c.text, c.line, c.trailing])).toEqual([
      ['trailing', 1, true],
      ['block\n comment', 2, false],
      ['x', 3, true],
      ['own line', 4, false],
    ]);
    expect(r.tokens.find((t) => t.text === 'c')!.line).toBe(5);
  });

  it('distinguishes character literals from attribute ticks', () => {
    expect(kinds("x <= '0';")).toEqual(['ident:x', 'op:<=', "char:'0'", 'op:;']);
    expect(kinds("clk'event")).toEqual(['ident:clk', "op:'", 'ident:event']);
    expect(kinds("a(3)'length")).toContain("op:'");
    expect(kinds("(others => '1')")).toContain("char:'1'");
    expect(kinds("std_logic'('1')")).toEqual(['ident:std_logic', "op:'", 'op:(', "char:'1'", 'op:)']);
  });

  it('lexes bit strings, based literals and numbers', () => {
    expect(kinds('x"0F" b"1010" 8X"FF" 12ub"1" 16#FF# 1_000 3.5e2')).toEqual([
      'bitstring:x"0F"',
      'bitstring:b"1010"',
      'bitstring:8X"FF"',
      'bitstring:12ub"1"',
      'number:16#FF#',
      'number:1_000',
      'number:3.5e2',
    ]);
  });

  it('lexes compound operators and strings with doubled quotes', () => {
    expect(kinds('a <= b; c := d => e /= f ** 2 "say ""hi"""')).toEqual([
      'ident:a', 'op:<=', 'ident:b', 'op:;', 'ident:c', 'op::=', 'ident:d', 'op:=>', 'ident:e', 'op:/=', 'ident:f',
      'op:**', 'number:2', 'string:"say ""hi"""',
    ]);
  });

  it('keeps extended identifiers case-sensitive', () => {
    const [t] = lex('\\My Signal\\').tokens;
    expect(t.lower).toBe('\\My Signal\\');
  });

  it('never throws on garbage', () => {
    expect(() => lex('§§ " unterminated\n\'x @@ /* open')).not.toThrow();
  });
});
