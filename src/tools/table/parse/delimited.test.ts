import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseDelimited, parseDsv, stripOuterEmpty } from './delimited';

const rows = (text: string, delim = ',') => parseDsv(text, delim).map((r) => [...r]);

describe('parseDelimited', () => {
  it('reads quoted cells with line breaks, delimiters and doubled quotes', () => {
    expect(rows('Name,Comment\n"Smith, J.","He said ""hi""\nthen left"\n')).toEqual([
      ['Name', 'Comment'],
      ['Smith, J.', 'He said "hi"\nthen left'],
    ]);
  });

  it('reads CRLF line ends, inside quotes too', () => {
    expect(rows('a,b\r\n"x\r\ny",2\r\n')).toEqual([
      ['a', 'b'],
      ['x\r\ny', '2'],
    ]);
    expect(rows('a\rb')).toEqual([['a'], ['b']]);
  });

  it('keeps a stray quote as text', () => {
    // Quoting starts only at the start of a cell and ends before a delimiter or line end.
    expect(rows('a\t"best", but slow\tz', '\t')).toEqual([['a', '"best", but slow', 'z']]);
    expect(rows('5" screen,2')).toEqual([['5" screen', '2']]);
    expect(rows('"open,1\nb,2')).toEqual([
      ['"open', '1'],
      ['b', '2'],
    ]);
  });

  it('reads a quoted start followed by more text as literal text', () => {
    expect(rows('"a" b\tc', '\t')).toEqual([['"a" b', 'c']]);
  });

  it('reads Excel quoting in tab-separated text', () => {
    expect(rows('a\t"line 1\nline 2"\t"say ""x"""\n', '\t')).toEqual([
      ['a', 'line 1\nline 2', 'say "x"'],
    ]);
  });

  it('marks rows with a quoted field', () => {
    const r = parseDelimited('""\n\n', ',');
    expect(r.map((x) => [...x])).toEqual([[''], ['']]);
    expect(r[0]?.quoted).toBe(true);
    expect(r[1]?.quoted).toBeUndefined();
  });
});

describe('parseDsv', () => {
  it('drops empty lines but keeps rows of empty cells and a quoted empty field', () => {
    expect(rows('a,b\n\n , \n,\n""\n   \n')).toEqual([['a', 'b'], [' ', ' '], ['', ''], ['']]);
  });

  it('keeps ragged rows as they are; padding happens in parse', () => {
    expect(rows('a,b,c\n1\n')).toEqual([['a', 'b', 'c'], ['1']]);
  });
});

describe('detectDelimiter', () => {
  it('picks the delimiter that splits most rows the same way', () => {
    expect(detectDelimiter('a,b,c\n1,2,3\n')).toBe('comma');
    expect(detectDelimiter('a|b\n1|2\n')).toBe('pipe');
    expect(detectDelimiter('Item;Price\nApple;1,20\nPear;0,95\n')).toBe('semicolon');
  });

  it('prefers tab, then semicolon, then comma, then pipe on ties', () => {
    expect(detectDelimiter('a\tb,c\n1\t2,3\n')).toBe('tab');
    expect(detectDelimiter('a;b,c\n1;2,3\n')).toBe('semicolon');
    expect(detectDelimiter('a,b|c\n1,2|3\n')).toBe('comma');
  });

  it('falls back to tab when nothing splits rows into two or more cells', () => {
    expect(detectDelimiter('one\ntwo\n')).toBe('tab');
    expect(detectDelimiter('')).toBe('tab');
  });

  it('samples long text and ignores the cut-off last row', () => {
    const line = 'a,b,c\n';
    expect(detectDelimiter(line.repeat(5000) + 'x\ty')).toBe('comma');
  });
});

describe('stripOuterEmpty', () => {
  it('drops the empty first and last cells of "| a | b |" lines', () => {
    const r = [
      ['', ' a ', ' b ', ''],
      ['', '1', '2', ''],
    ];
    stripOuterEmpty(r);
    expect(r).toEqual([
      [' a ', ' b '],
      ['1', '2'],
    ]);
  });

  it('keeps them when one row has text there', () => {
    const r = [
      ['', 'a', ''],
      ['x', '1', ''],
    ];
    stripOuterEmpty(r);
    expect(r).toEqual([
      ['', 'a'],
      ['x', '1'],
    ]);
  });
});
