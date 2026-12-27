// Markdown, HTML, CSV, TSV and JSON output.
import { describe, expect, it } from 'vitest';
import type { TableModel } from '../grid';
import { splitMdRow } from '../parse/markdown';
import { parseDsv } from '../parse/delimited';
import { toCsv } from './csv';
import { escHtml, toHtml } from './html';
import { jsonKeys, toJson } from './json';
import { escMd, toMarkdown } from './markdown';
import { len, pad } from './pad';
import { toTsv } from './tsv';

const model = (rows: string[][], extra: Partial<TableModel> = {}): TableModel => ({
  rows,
  merges: [],
  aligns: [],
  header: true,
  ...extra,
});

const merged = model(
  [
    ['Group', '', 'X'],
    ['A', 'B', ''],
    ['1', '2', '3'],
  ],
  {
    merges: [
      { r: 0, c: 0, rs: 1, cs: 2 },
      { r: 0, c: 2, rs: 2, cs: 1 },
    ],
  },
);

describe('pad', () => {
  it('counts code points and pads by alignment', () => {
    expect(len('😀é')).toBe(2);
    expect(pad('ab', 5, 'r')).toBe('   ab');
    expect(pad('ab', 5, 'c')).toBe(' ab  ');
    expect(pad('ab', 5, 'l')).toBe('ab   ');
    expect(pad('abcdef', 3, 'l')).toBe('abcdef');
  });
});

describe('toMarkdown', () => {
  it('pads columns and writes alignment colons', () => {
    expect(
      toMarkdown(
        model(
          [
            ['Item', 'Qty'],
            ['Apple', '3'],
          ],
          { aligns: [null, 'c'] },
        ),
      ),
    ).toBe('| Item  | Qty |\n| ----- | :-: |\n| Apple |  3  |\n');
    expect(
      toMarkdown(
        model([
          ['a', 'n'],
          ['x', '12'],
        ]),
      ),
    ).toBe('| a   |   n |\n| --- | --: |\n| x   |  12 |\n');
  });

  it('adds an empty header row when the table has none', () => {
    expect(toMarkdown(model([['a']], { header: false }))).toBe('|     |\n| --- |\n| a   |\n');
  });

  it('escapes pipes and writes line breaks as <br>, so they read back the same', () => {
    for (const cell of ['a|b', 'line 1\nline 2', 'text <br> tag', 'a\\<br>b']) {
      const written = escMd(cell);
      expect(splitMdRow(`| ${written} |`)[0], cell).toBe(cell);
    }
    expect(escMd('a|b\nc<br>')).toBe('a\\|b<br>c\\<br>');
  });
});

describe('toHtml', () => {
  it('escapes text and writes line breaks as <br>', () => {
    expect(escHtml('<a href="x">&</a>\nb')).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;<br>b',
    );
  });

  it('writes the head, spans, scopes and alignment', () => {
    expect(toHtml(merged)).toBe(
      [
        '<table>',
        '  <thead>',
        '    <tr>',
        '      <th colspan="2" scope="colgroup" style="text-align: center">Group</th>',
        '      <th rowspan="2" scope="col" style="text-align: right">X</th>',
        '    </tr>',
        '    <tr>',
        '      <th style="text-align: right">A</th>',
        '      <th style="text-align: right">B</th>',
        '    </tr>',
        '  </thead>',
        '  <tbody>',
        '    <tr>',
        '      <td style="text-align: right">1</td>',
        '      <td style="text-align: right">2</td>',
        '      <td style="text-align: right">3</td>',
        '    </tr>',
        '  </tbody>',
        '</table>',
        '',
      ].join('\n'),
    );
  });

  it('has no head without a header row', () => {
    expect(toHtml(model([['a']], { header: false }))).toBe(
      '<table>\n  <tbody>\n    <tr>\n      <td>a</td>\n    </tr>\n  </tbody>\n</table>\n',
    );
  });
});

describe('toCsv and toTsv', () => {
  const rows = [
    ['a,b', 'say "hi"', 'x\ty'],
    ['line\nbreak', '', 'plain'],
  ];

  it('writes CSV with CRLF line ends and quotes where needed', () => {
    expect(toCsv({ rows })).toBe('"a,b","say ""hi""",x\ty\r\n"line\nbreak",,plain\r\n');
  });

  it('writes TSV quoted the way spreadsheets read it back', () => {
    const tsv = toTsv({ rows });
    expect(tsv).toBe('a,b\t"say ""hi"""\t"x\ty"\n"line\nbreak"\t\tplain\n');
    expect(parseDsv(tsv, '\t').map((r) => [...r])).toEqual(rows);
  });

  it('writes an empty one-column row as "" so it is not a blank line', () => {
    expect(toCsv({ rows: [['a'], ['']] })).toBe('a\r\n""\r\n');
    expect(toTsv({ rows: [['a'], ['']] })).toBe('a\n""\n');
  });

  it('gives nothing for an empty table', () => {
    expect(toCsv({ rows: [] })).toBe('');
    expect(toTsv({ rows: [] })).toBe('');
  });
});

describe('toJson', () => {
  it('names empty and repeated keys', () => {
    expect(jsonKeys(['a', '', 'a', 'a (2)', ' a  ', 'a'])).toEqual([
      'a',
      'Column 2',
      'a (2)',
      'a (2) (2)',
      'a (3)',
      'a (4)',
    ]);
  });

  it('keeps keys in column order, numbers and __proto__ included, and values as text', () => {
    expect(
      toJson(
        model([
          ['name', '2024', '__proto__'],
          ['007', '1,5', 'x'],
        ]),
      ),
    ).toBe('[\n  {\n    "name": "007",\n    "2024": "1,5",\n    "__proto__": "x"\n  }\n]\n');
  });

  it('joins header rows of merged cells into keys', () => {
    expect(toJson(merged)).toBe(
      '[\n  {\n    "Group / A": "1",\n    "Group / B": "2",\n    "X": "3"\n  }\n]\n',
    );
  });

  it('writes arrays without a header row, and [] for a header alone', () => {
    expect(toJson(model([['a', 'b']], { header: false }))).toBe(
      '[\n  [\n    "a",\n    "b"\n  ]\n]\n',
    );
    expect(toJson(model([['a', 'b']]))).toBe('[]\n');
  });
});
