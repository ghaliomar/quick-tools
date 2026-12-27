import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded } from '../types.ts';
import { C39, code39, code39Check } from './code39.ts';

describe('Code 39', () => {
  it('wraps the data in * start and stop characters with narrow gaps', () => {
    const enc = code39('A') as Encoded;
    // Three characters of 9 elements (3 wide at 3 modules, 6 narrow) = 15 modules, plus 2 gaps.
    expect(enc.bits).toHaveLength(3 * 15 + 2);
    expect(enc.bits.startsWith('1000101110111010')).toBe(true); // * = 010010100
    expect(C39['*']).toBe('010010100');
  });

  it('computes the mod 43 check character', () => {
    expect(code39Check('CODE39')).toBe('W');
    expect(code39Check('A')).toBe('A');
    expect((code39('CODE39', { c39check: true }) as Encoded).value).toBe('CODE39W');
  });

  it('converts a to z to capitals and says so', () => {
    const enc = code39('code-39') as Encoded;
    expect(enc.value).toBe('CODE-39');
    expect(enc.notes[0]?.text).toContain('Converted to capitals');
  });

  it('rejects * and characters outside its set', () => {
    expect(isRejected(code39('A*B'))).toBe(true);
    expect(isRejected(code39('ß'))).toBe(true);
    expect(isRejected(code39(''))).toBe(true);
  });
});
