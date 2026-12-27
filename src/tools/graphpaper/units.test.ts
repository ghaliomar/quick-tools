import { describe, expect, it } from 'vitest';
import {
  defaultPage,
  defaultUnit,
  formatLength,
  lengthToken,
  pageSize,
  parseLength,
  toUnit,
} from './units';

describe('units', () => {
  it('picks Letter and inches for the US and Canada, A4 and mm elsewhere', () => {
    expect([defaultPage('en-US'), defaultUnit('en-US')]).toEqual(['letter', 'in']);
    expect([defaultPage('en-CA'), defaultUnit('en-CA')]).toEqual(['letter', 'in']);
    expect([defaultPage('fr-FR'), defaultUnit('fr-FR')]).toEqual(['a4', 'mm']);
    expect([defaultPage(''), defaultUnit('')]).toEqual(['a4', 'mm']);
  });

  it('reads lengths with or without a unit', () => {
    expect(parseLength('5mm', 'in')).toBe(5);
    expect(parseLength('0.25in', 'mm')).toBeCloseTo(6.35, 12);
    expect(parseLength('1cm', 'mm')).toBe(10);
    expect(parseLength('72pt', 'mm')).toBeCloseTo(25.4, 12);
    expect(parseLength('2', 'in')).toBeCloseTo(50.8, 12);
    expect(parseLength('-2mm', 'mm')).toBeNull();
    expect(parseLength('5 furlongs', 'mm')).toBeNull();
  });

  it('writes lengths in the unit where they are exact', () => {
    expect(lengthToken(5, 'mm')).toBe('5mm');
    expect(lengthToken(6.35, 'in')).toBe('0.25in');
    expect(lengthToken(6.35, 'mm')).toBe('6.35mm');
    // 5 mm is not a round number of inches, so it stays in mm.
    expect(lengthToken(5, 'in')).toBe('5mm');
    expect(lengthToken(25.4 / 3, 'in')).toBe('8.466667mm');
  });

  it('shows lengths rounded for their unit', () => {
    expect(toUnit(5, 'in')).toBe(0.1969);
    expect(formatLength(7.1, 'mm')).toBe('7.1 mm');
    expect(formatLength(12.7, 'in')).toBe('0.5 in');
  });

  it('gives page sizes in mm and points, turned for landscape', () => {
    expect(pageSize('a4', 'portrait', [0, 0])).toEqual({ mm: [210, 297], pt: [595.28, 841.89] });
    expect(pageSize('letter', 'landscape', [0, 0])).toEqual({ mm: [279.4, 215.9], pt: [792, 612] });
  });

  it('keeps a custom size as given, whatever the orientation', () => {
    for (const orientation of ['portrait', 'landscape'] as const) {
      const wide = pageSize('custom', orientation, [300, 200]);
      expect(wide.mm).toEqual([300, 200]);
      expect(wide.pt[0]).toBeCloseTo(850.394, 3);
      expect(pageSize('custom', orientation, [150, 220]).mm).toEqual([150, 220]);
    }
  });
});
