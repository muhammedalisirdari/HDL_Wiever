export { parseVhdl } from './parser';
export { evaluate, evaluateInt, formatValue } from './eval';
export { lex } from './lexer';

/** File extensions handled by the VHDL frontend. */
export const VHDL_EXTENSIONS = ['.vhd', '.vhdl', '.vho', '.vht'];
