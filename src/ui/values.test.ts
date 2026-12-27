import { describe, expect, it } from 'vitest';
import { fitNumber, normalizeHex, parseNumber } from './values';

describe('parseNumber', () => {
  it('reads integers, decimals and exponents', () => {
    expect(parseNumber('42')).toBe(42);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('.25')).toBe(0.25);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('2.')).toBe(2);
  });

  it('accepts a comma as the decimal separator', () => {
    expect(parseNumber('1,5')).toBe(1.5);
  });

  it('returns null for text that is not a number', () => {
    for (const text of ['', ' ', 'abc', '1.2.3', '12px', '-', '.', 'Infinity', '0x10']) {
      expect(parseNumber(text), text).toBeNull();
    }
  });

  it('fits the value to the limits', () => {
    expect(parseNumber('500', { max: 100 })).toBe(100);
    expect(parseNumber('-1', { min: 0 })).toBe(0);
    expect(parseNumber('7', { step: 5 })).toBe(5);
  });
});

describe('fitNumber', () => {
  it('snaps to steps counted from min', () => {
    expect(fitNumber(12, { min: 1, step: 5 })).toBe(11);
    expect(fitNumber(14, { min: 1, step: 5 })).toBe(16);
  });

  it('removes floating point noise', () => {
    expect(fitNumber(0.1 + 0.2, { step: 0.1 })).toBe(0.3);
    expect(fitNumber(2.675, { step: 0.05 })).toBe(2.7);
  });

  it('clamps after snapping', () => {
    expect(fitNumber(99, { min: 0, max: 98, step: 5 })).toBe(98);
  });

  it('leaves the value alone without limits', () => {
    expect(fitNumber(1.2345)).toBe(1.2345);
  });
});

describe('normalizeHex', () => {
  it('reads six and three digit colors with or without #', () => {
    expect(normalizeHex('#0A7655')).toBe('#0a7655');
    expect(normalizeHex('0a7655')).toBe('#0a7655');
    expect(normalizeHex('#abc')).toBe('#aabbcc');
    expect(normalizeHex(' FFF ')).toBe('#ffffff');
  });

  it('returns null for anything else', () => {
    for (const text of ['', '#', '#12', '#1234', '#12345', '#1234567', 'red', '#ggg']) {
      expect(normalizeHex(text), text).toBeNull();
    }
  });
});
