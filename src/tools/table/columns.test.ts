import { describe, expect, it } from 'vitest';
import { aligns, isLooseNumber, siFormat } from './columns';
import type { TableModel } from './grid';

const model = (rows: string[][], extra: Partial<TableModel> = {}): TableModel => ({
  rows,
  merges: [],
  aligns: [],
  header: true,
  ...extra,
});

describe('isLooseNumber', () => {
  it('reads numbers as people write them', () => {
    for (const s of [
      '3',
      '-2.5',
      '+1e5',
      '.5',
      '1,234',
      '$5',
      '12 %',
      '(4)',
      '−3',
      '1\u00a0000',
      '€ 9',
    ])
      expect(isLooseNumber(s), s).toBe(true);
    for (const s of ['', 'abc', '1.2.3', '$', '2x']) expect(isLooseNumber(s), s).toBe(false);
  });
});

describe('aligns', () => {
  it('right-aligns columns of numbers below the header', () => {
    expect(
      aligns(
        model([
          ['Name', 'Value'],
          ['a', '1'],
          ['b', ''],
        ]),
      ),
    ).toEqual(['l', 'r']);
  });

  it('lets the input and then the override win', () => {
    const m = model(
      [
        ['a', 'b', 'c'],
        ['x', '1', '2'],
      ],
      { aligns: ['c', null, null], override: [null, null, 'l'] },
    );
    expect(aligns(m)).toEqual(['c', 'r', 'l']);
  });
});

describe('siFormat', () => {
  it('gives the table-format of a column of plain numbers', () => {
    const m = model([
      ['h', 'g', 'k'],
      ['12.5', '-3', '1,5'],
      ['1.25', '4', '2'],
    ]);
    expect(siFormat(m, 0)).toBe('2.2');
    expect(siFormat(m, 1)).toBe('-1');
    expect(siFormat(m, 2)).toBeNull();
  });
});
