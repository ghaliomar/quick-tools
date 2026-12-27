import { describe, expect, it } from 'vitest';
import { num, rgbTriple } from './number.ts';

describe('num', () => {
  it('rounds to 4 decimals without trailing zeros', () => {
    expect(num(1)).toBe('1');
    expect(num(0.5)).toBe('0.5');
    expect(num(1 / 3)).toBe('0.3333');
    expect(num(2.00004)).toBe('2');
    expect(num(2.00005)).toBe('2.0001');
    expect(num(-1.23456)).toBe('-1.2346');
    expect(num(-0.00001)).toBe('0');
    expect(num(123456.789)).toBe('123456.789');
  });
});

describe('rgbTriple', () => {
  it('writes channels from 0 to 1', () => {
    expect(rgbTriple('#000000')).toBe('0 0 0');
    expect(rgbTriple('#ffffff')).toBe('1 1 1');
    expect(rgbTriple('#336699')).toBe('0.2 0.4 0.6');
    expect(rgbTriple('#1a2b3c')).toBe('0.102 0.1686 0.2353');
  });
});
