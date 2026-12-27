import { describe, expect, it } from 'vitest';
import { arrowTable, headerNames, sheetColumns, type Cell } from './excel';

const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

describe('sheetColumns', () => {
  it('takes a row of text as the header and types each column', () => {
    const rows: Cell[][] = [
      ['name', 'born', 'visits', 'score', 'active', 'seen'],
      ['Ada', day(2024, 1, 15), 3, 1.5, true, new Date(Date.UTC(2024, 0, 1, 9, 30))],
      ['Zoë', day(2023, 11, 2), null, 2, false, day(2024, 1, 2)],
      ['Bob', null, 12, null, null, null],
    ];
    const cols = sheetColumns(rows);
    expect(cols?.map((c) => [c.name, c.kind])).toEqual([
      ['name', 'text'],
      ['born', 'date'],
      ['visits', 'integer'],
      ['score', 'number'],
      ['active', 'boolean'],
      ['seen', 'timestamp'],
    ]);
    expect(cols?.[2]?.values).toEqual([3, null, 12]);
  });

  it('makes mixed columns text, with dates written out', () => {
    const cols = sheetColumns([
      ['id', 'code'],
      [1, 'A7'],
      ['x', day(2024, 3, 1)],
    ]);
    expect(cols?.map((c) => c.kind)).toEqual(['text', 'text']);
    expect(cols?.[0]?.values).toEqual(['1', 'x']);
    expect(cols?.[1]?.values).toEqual(['A7', '2024-03-01']);
  });

  it('names columns column0… when the first row holds numbers', () => {
    const cols = sheetColumns([
      [1, 2],
      [3, 4],
    ]);
    expect(cols?.map((c) => c.name)).toEqual(['column0', 'column1']);
    expect(cols?.[0]?.values).toEqual([1, 3]);
  });

  it('fills short rows with empty cells and treats empty strings as empty', () => {
    const cols = sheetColumns([['a', 'b', 'c'], [1], [2, '', 5]]);
    expect(cols?.map((c) => c.values)).toEqual([
      [1, 2],
      [null, ''],
      [null, 5],
    ]);
    expect(cols?.[2]?.kind).toBe('integer');
  });

  it('returns null for an empty sheet', () => {
    expect(sheetColumns([])).toBeNull();
    expect(sheetColumns([[]])).toBeNull();
  });
});

describe('headerNames', () => {
  it('fills blanks and numbers repeats as DuckDB does for CSV', () => {
    expect(headerNames(['a', null, 'a', 'A', ''], 6)).toEqual([
      'a',
      'column1',
      'a_1',
      'A_2',
      'column4',
      'column5',
    ]);
  });
});

describe('arrowTable', () => {
  it('keeps column order and maps kinds to Arrow types', () => {
    const cols = sheetColumns([
      ['2024', 'name', 'when', 'n', 'x', 'ok', 'at'],
      [1, 'a', day(2024, 1, 2), 1.5, 7, true, new Date(Date.UTC(2024, 0, 1, 12))],
      [2, null, null, null, null, null, null],
    ]);
    const table = arrowTable(cols ?? []);
    expect(table.schema.fields.map((f) => f.name)).toEqual([
      '2024',
      'name',
      'when',
      'n',
      'x',
      'ok',
      'at',
    ]);
    expect(table.schema.fields.map((f) => String(f.type))).toEqual([
      'Int32',
      'Utf8',
      'Date32<DAY>',
      'Float64',
      'Int32',
      'Bool',
      'Timestamp<MILLISECOND>',
    ]);
    expect(table.numRows).toBe(2);
    expect(table.getChild('name')?.toArray()).toEqual(['a', null]);
    expect(table.getChild('when')?.get(0)).toBe(Date.UTC(2024, 0, 2));
    expect(table.getChild('when')?.get(1)).toBeNull();
  });
});
