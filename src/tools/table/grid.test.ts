import { describe, expect, it } from 'vitest';
import { cleanMerges, headRows, isPlaceholder, layoutCells, spanGrid, TableTooBig } from './grid';

const cells = (...texts: string[]) => texts.map((text) => ({ text }));

describe('cleanMerges', () => {
  it('keeps merges inside the table and drops 1 × 1 and overlapping ones', () => {
    expect(
      cleanMerges(
        [
          { r: 1, c: 1, rs: 5, cs: 5 },
          { r: 0, c: 0, rs: 2, cs: 2 },
          { r: 2, c: 2, rs: 1, cs: 1 },
          { r: 9, c: 0, rs: 2, cs: 1 },
        ],
        3,
        3,
      ),
    ).toEqual([{ r: 0, c: 0, rs: 2, cs: 2 }]);
  });
});

describe('layoutCells', () => {
  it('lays out spans the way HTML tables do', () => {
    const g = layoutCells(
      [
        [
          { text: 'A', rs: 2 },
          { text: 'B', cs: 2 },
        ],
        cells('x', 'y'),
      ],
      false,
    );
    expect(g.rows).toEqual([
      ['A', 'B', ''],
      ['', 'x', 'y'],
    ]);
    expect(g.merges).toEqual([
      { r: 0, c: 0, rs: 2, cs: 1 },
      { r: 0, c: 1, rs: 1, cs: 2 },
    ]);
    expect(g.ragged).toBe(false);
  });

  it('stops a rowspan at the end of its row group, and runs rowspan="0" to it', () => {
    const g = layoutCells(
      [
        [
          { text: 'h', rs: 5 },
          { text: 'z', rs: 0 },
        ],
        cells('a'),
        cells('b', 'c'),
      ],
      false,
      { groups: [0, 1, 1] },
    );
    expect(g.merges).toEqual([]);
    const zero = layoutCells(
      [[{ text: 'z', rs: 0 }, ...cells('1')], cells('2'), cells('3')],
      false,
      {
        groups: [0, 0, 1],
      },
    );
    expect(zero.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 1 }]);
  });

  it('removes hidden rows and shortens the spans that cross them', () => {
    const g = layoutCells([[{ text: 'A', rs: 3 }, ...cells('1')], cells('2'), cells('3')], false, {
      hidden: [false, true, false],
    });
    expect(g.rows).toEqual([
      ['A', '1'],
      ['', '3'],
    ]);
    expect(g.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 1 }]);
  });

  it('marks rows that come up short, but not empty rows under a rowspan', () => {
    expect(layoutCells([cells('a', 'b'), cells('c')], false).ragged).toBe(true);
    expect(layoutCells([[{ text: 'a', rs: 2 }, ...cells('b')], []], false).ragged).toBe(false);
  });

  it('refuses a merged cell over 1,000 columns', () => {
    expect(() => layoutCells([[{ text: 'a', cs: 1001 }]], false)).toThrow(TableTooBig);
  });
});

describe('isPlaceholder', () => {
  it('takes empty cells and color or spacing commands', () => {
    expect(isPlaceholder('')).toBe(true);
    expect(isPlaceholder('\\cellcolor{gray!20}')).toBe(true);
    expect(isPlaceholder('\\cellcolor[HTML]{EEEEEE} \\hspace*{1em}')).toBe(true);
    expect(isPlaceholder('\\rule{0pt}{2ex}')).toBe(true);
    expect(isPlaceholder('x')).toBe(false);
  });
});

describe('headRows and spanGrid', () => {
  const rows = [
    ['G', '', 'H'],
    ['a', 'b', ''],
    ['1', '2', '3'],
  ];
  const merges = [
    { r: 0, c: 0, rs: 1, cs: 2 },
    { r: 0, c: 2, rs: 2, cs: 1 },
  ];

  it('grows the header to the rows its merged cells reach', () => {
    expect(headRows({ rows, merges, header: true })).toBe(2);
    expect(headRows({ rows, merges: [], header: true })).toBe(1);
    expect(headRows({ rows, merges: [], header: true, headCount: 2 })).toBe(2);
    expect(headRows({ rows, merges, header: false })).toBe(0);
  });

  it('marks anchors and covered cells', () => {
    const g = spanGrid({ rows, merges });
    expect(g[0]?.[0]?.a).toBe(merges[0]);
    expect(g[0]?.[1]?.cov).toBe(merges[0]);
    expect(g[1]?.[2]?.cov).toBe(merges[1]);
    expect(g[2]?.[0]).toBeNull();
  });
});
