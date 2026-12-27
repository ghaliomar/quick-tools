import { describe, expect, it } from 'vitest';
import { TableTooBig } from '../grid';
import { detectFormat, parse } from '.';

describe('detectFormat', () => {
  it('checks Markdown, then LaTeX, then delimiters', () => {
    expect(detectFormat('| a | b |\n|---|---|')).toBe('md');
    expect(detectFormat('\\begin{tabular}{l} a | b \\end{tabular}')).toBe('latex');
    expect(detectFormat('a;b\n1;2')).toBe('semicolon');
  });
});

describe('parse', () => {
  it('pads short rows and says so', () => {
    const r = parse('a\tb\tc\n1\n', 'auto');
    expect(r.rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '', ''],
    ]);
    expect(r.ragged).toBe(true);
    expect(r.format).toBe('tab');
    expect(r.header).toBeNull();
  });

  it('trims cells and turns CRLF inside them into LF', () => {
    expect(parse('" a\r\nb ", c \r\n', 'comma').rows).toEqual([['a\nb', 'c']]);
  });

  it('strips the outer pipes of pipe-separated rows', () => {
    expect(parse('| a | b |\n| 1 | 2 |', 'pipe').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('reads Markdown with its header and alignments', () => {
    const r = parse('| a | b |\n|:-:|--:|\n| 1 | 2 |', 'auto');
    expect(r).toMatchObject({ format: 'md', header: true, aligns: ['c', 'r'] });
  });

  it('reads LaTeX and keeps what it says about itself', () => {
    const r = parse('\\begin{tabular}{|l|}\\hline a \\\\\\hline\\end{tabular}', 'auto');
    expect(r.format).toBe('latex');
    expect(r.latex?.style).toBe('grid');
  });

  it('gives an empty result for empty input, with the format only when chosen', () => {
    expect(parse('  \n', 'auto')).toMatchObject({ rows: [], format: null });
    expect(parse('', 'latex')).toMatchObject({ rows: [], format: 'latex' });
  });

  it('uses the format chosen by hand', () => {
    expect(parse('a,b\n1,2', 'tab').rows).toEqual([['a,b'], ['1,2']]);
  });

  it('refuses tables past the limits', () => {
    expect(() => parse('a,'.repeat(16384) + 'a', 'comma')).toThrow(TableTooBig);
    expect(() => parse('a,'.repeat(16384) + 'a', 'comma')).toThrow(
      'This table has 16,385 columns or more; the most this page handles is 16,384, as many as a spreadsheet.',
    );
    // 2,000 rows of 1 cell and one of 2,001 cells: 4,002,000 cells once filled out.
    const wide = 'x,'.repeat(2000) + 'x\n' + 'y\n'.repeat(2000);
    expect(() => parse(wide, 'comma')).toThrow(
      'With its short rows filled out, this table would have 4,004,001 cells; the most this page converts is 4,000,000.',
    );
  });
});
