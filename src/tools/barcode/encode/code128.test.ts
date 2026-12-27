import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded } from '../types.ts';
import { C128, code128, code128Values, FNC1 } from './code128.ts';

const START_A = 103;
const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const SHIFT = 98;

/** The check value of symbol values from the start symbol on. */
function check(values: number[]): number {
  return values.reduce((sum, v, i) => sum + v * Math.max(i, 1), 0) % 103;
}

describe('Code 128 code sets', () => {
  it('uses set C for an even run of digits', () => {
    const v = code128Values('1234567890') ?? [];
    expect(v.slice(0, 6)).toEqual([START_C, 12, 34, 56, 78, 90]);
    expect(v.at(-2)).toBe(check(v.slice(0, -2)));
    expect(v.at(-1)).toBe(106);
  });

  it('uses set B for text', () => {
    const v = code128Values('Hello') ?? [];
    expect(v.slice(0, 6)).toEqual([START_B, 40, 69, 76, 76, 79]);
  });

  it('switches to set C for a long run of digits inside text', () => {
    const v = code128Values('ab12345678cd') ?? [];
    expect(v.slice(0, 8)).toEqual([START_B, 65, 66, CODE_C, 12, 34, 56, 78]);
    expect(v[8]).toBe(CODE_B);
  });

  it('uses set A for control characters, with SHIFT for a single lowercase letter', () => {
    const v = code128Values('\tA\tb\t') ?? [];
    expect(v[0]).toBe(START_A);
    expect(v).toContain(SHIFT);
  });

  it('keeps _ in set A next to control characters', () => {
    // _ (95) is the last character set A holds, so no SHIFT or switch is needed.
    const v = code128Values('\t_\t') ?? [];
    expect(v.slice(0, 4)).toEqual([START_A, 73, 63, 73]);
    expect(v).toHaveLength(6);
  });

  it('writes FNC1 as value 102 in any set', () => {
    const v = code128Values([FNC1, 49, 50]) ?? [];
    expect(v.slice(0, 3)).toEqual([START_C, 102, 12]);
  });

  it('picks the fewest symbols', () => {
    // Nine digits: start, one digit in set A or B, a switch, four pairs in set C, check, stop.
    expect(code128Values('123456789')).toHaveLength(9);
  });

  it('every symbol has 11 modules and STOP 13', () => {
    for (const w of C128.slice(0, 106)) expect([...w].reduce((a, d) => a + Number(d), 0)).toBe(11);
    expect([...(C128[106] ?? '')].reduce((a, d) => a + Number(d), 0)).toBe(13);
  });
});

describe('code128', () => {
  it('encodes text and counts symbols', () => {
    const enc = code128('ABC-12345') as Encoded;
    expect(enc.bits).toHaveLength((enc.symbols ?? 0) * 11 + 2);
    expect(enc.text).toEqual({ kind: 'center', s: 'ABC-12345' });
  });

  it('shows control characters as spaces in the text', () => {
    expect((code128('a\tb') as Encoded).text.s).toBe('a b');
  });

  it('rejects characters outside basic ASCII and empty input', () => {
    const r = code128('café');
    expect(isRejected(r) && r.error).toContain('"é"');
    expect(isRejected(code128(''))).toBe(true);
  });
});
