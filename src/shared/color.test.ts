import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  hexToRgb,
  luminance,
  normalizeHex,
  srgbToLinear,
  validHex,
} from './color.ts';

describe('validHex', () => {
  it('accepts #rrggbb in any case and lowers it', () => {
    expect(validHex('#AbCdEf')).toBe('#abcdef');
    expect(validHex('#000000')).toBe('#000000');
  });

  it('rejects anything else', () => {
    for (const bad of [
      '',
      '#fff',
      'abcdef',
      '#abcdeg',
      '#abcdef0',
      ' #abcdef',
      '#abcdef ',
      'red',
    ]) {
      expect(validHex(bad)).toBeNull();
    }
  });
});

describe('hexToRgb', () => {
  it('splits the channels', () => {
    expect(hexToRgb('#000000')).toEqual([0, 0, 0]);
    expect(hexToRgb('#ffffff')).toEqual([255, 255, 255]);
    expect(hexToRgb('#1a2B3c')).toEqual([26, 43, 60]);
  });

  it('reads invalid input as black', () => {
    expect(hexToRgb('#zzzzzz')).toEqual([0, 0, 0]);
    expect(hexToRgb('')).toEqual([0, 0, 0]);
  });
});

describe('luminance and contrastRatio', () => {
  it('follow WCAG', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1, 12);
    expect(luminance('#ff0000')).toBeCloseTo(0.2126, 12);
    expect(luminance('#808080')).toBeCloseTo(0.2158605, 6);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 10);
    expect(contrastRatio('#336699', '#336699')).toBe(1);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.4783, 3);
  });

  it('converts channels to linear light on both sides of the knee', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(10)).toBeCloseTo(10 / 255 / 12.92, 12);
    expect(srgbToLinear(11)).toBeCloseTo(Math.pow((11 / 255 + 0.055) / 1.055, 2.4), 12);
    expect(srgbToLinear(255)).toBeCloseTo(1, 12);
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
