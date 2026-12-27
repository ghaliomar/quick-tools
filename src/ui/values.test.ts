import { describe, expect, it } from 'vitest';
import { decimalPlaces, fitNumber, parseNumber } from './values';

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
    expect(parseNumber('0,25', { step: 0.05 })).toBe(0.25);
  });

  it('rejects a comma before exactly three digits, whatever the step', () => {
    expect(parseNumber('1,000')).toBeNull();
    expect(parseNumber('1,000', { step: 0.001 })).toBeNull();
    expect(parseNumber('2,5')).toBe(2.5);
    expect(parseNumber('0,1234')).toBe(0.1234);
    expect(parseNumber('12,345')).toBeNull();
    expect(parseNumber('1,5')).toBe(1.5);
  });

  it('reads a comma before three digits as a decimal point after a whole part of 0', () => {
    expect(parseNumber('0,254')).toBe(0.254);
    expect(parseNumber('-0,125')).toBe(-0.125);
    expect(parseNumber('0,254', { step: 0.001 })).toBe(0.254);
  });

  it('rejects a comma when the step is 1 or more, since it may separate thousands', () => {
    expect(parseNumber('1,024', { min: 64, step: 1 })).toBeNull();
    expect(parseNumber('1,5', { step: 1 })).toBeNull();
    expect(parseNumber('1024', { min: 64, step: 1 })).toBe(1024);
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

  it('keeps the decimals of tiny steps and of min', () => {
    expect(fitNumber(0.00000034, { step: 1e-7 })).toBe(3e-7);
    expect(fitNumber(2.2, { min: 0.5, step: 1 })).toBe(2.5);
  });

  it('clamps after snapping', () => {
    expect(fitNumber(99, { min: 0, max: 98, step: 5 })).toBe(98);
  });

  it('leaves the value alone without limits', () => {
    expect(fitNumber(1.2345)).toBe(1.2345);
  });
});

describe('decimalPlaces', () => {
  it('counts digits after the point', () => {
    expect(decimalPlaces(1)).toBe(0);
    expect(decimalPlaces(0.05)).toBe(2);
    expect(decimalPlaces(1e-7)).toBe(7);
    expect(decimalPlaces(1.5e-7)).toBe(8);
    expect(decimalPlaces(1e21)).toBe(0);
  });
});
