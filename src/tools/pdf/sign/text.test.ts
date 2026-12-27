import { describe, expect, it } from 'vitest';
import {
  autoFontSize,
  isWinAnsi,
  missingCharacters,
  normalizeText,
  optionLabel,
  parseDA,
  readableName,
  todayText,
  wrapLines,
} from './text';

describe('isWinAnsi', () => {
  it('takes Latin-1, the WinAnsi extras and line breaks', () => {
    expect(isWinAnsi('Ünïcødé “quotes” – €\nnext')).toBe(true);
    expect(isWinAnsi('Привет')).toBe(false);
    expect(isWinAnsi('tab\there')).toBe(false);
    expect(isWinAnsi('😀')).toBe(false);
  });
  it('missingCharacters lists each rejected character once', () => {
    expect(missingCharacters('aПрПb\n', isWinAnsi)).toEqual(['П', 'р']);
  });
});

describe('normalizeText', () => {
  it('keeps line breaks only in multi-line fields', () => {
    expect(normalizeText('a\r\nb\tc', false)).toBe('a b c');
    expect(normalizeText('a\rb\tc', true)).toBe('a\nb    c');
    expect(normalizeText(null, false)).toBe('');
    // A letter and a combining mark become one character where Unicode has one.
    expect(normalizeText('e\u0301', false)).toBe('é');
  });
});

describe('names', () => {
  it('optionLabel decodes hyperref escapes', () => {
    expect(optionLabel('\\376\\377\\000S\\000m')).toBe('Sm');
    expect(optionLabel('plain')).toBe('plain');
  });
  it('readableName', () => {
    expect(readableName('address.postCode')).toBe('Post code');
    expect(readableName('form[0].ZIP_code')).toBe('ZIP code');
    expect(readableName('row[2]')).toBe('Row');
    expect(readableName('')).toBe('Unnamed field');
  });
});

describe('fonts and layout', () => {
  it('autoFontSize', () => {
    expect(autoFontSize(20, false)).toBeCloseTo(12.4);
    expect(autoFontSize(100, false)).toBe(14);
    expect(autoFontSize(100, true)).toBe(10);
    expect(autoFontSize(2, true)).toBe(4);
  });
  it('parseDA', () => {
    expect(parseDA('/Helv 12 Tf 0 0 1 rg')).toEqual({ font: 'Helv', size: 12, color: '0 0 1 rg' });
    expect(parseDA('0.5 g /TiRo 0 Tf')).toEqual({ font: 'TiRo', size: 0, color: '0.5 g' });
    expect(parseDA(null)).toEqual({ font: 'Helv', size: 0, color: '0 g' });
    // Wrong operand counts or values fall back to the defaults.
    expect(parseDA('/Helv x Tf 1 0 rg')).toEqual({ font: 'Helv', size: 0, color: '0 g' });
    expect(parseDA('/Cour 9 Tf 0.2 0.4 g')).toEqual({ font: 'Cour', size: 9, color: '0.4 g' });
    expect(parseDA('/Helv -3 Tf a b c rg')).toEqual({ font: 'Helv', size: 0, color: '0 g' });
    // Absurd sizes mean automatic.
    expect(parseDA('/F 99999 Tf 0 g')).toEqual({ font: 'F', size: 0, color: '0 g' });
    expect(parseDA('/F 1000 Tf 0 g').size).toBe(1000);
  });
  it('wrapLines breaks at spaces and cuts long words', () => {
    const measure = (s: string) => s.length;
    expect(wrapLines('one two three', 7, measure)).toEqual(['one two', 'three']);
    expect(wrapLines('xx abcdefghij', 4, measure)).toEqual(['xx', 'abcd', 'efgh', 'ij']);
    expect(wrapLines('a\n\nb', 4, measure)).toEqual(['a', '', 'b']);
  });
  it('todayText uses the locale', () => {
    expect(todayText('en-US', new Date(2026, 0, 31))).toBe('1/31/2026');
    expect(todayText('de-DE', new Date(2026, 0, 31))).toBe('31.1.2026');
  });
});
