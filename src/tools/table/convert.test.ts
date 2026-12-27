import { describe, expect, it } from 'vitest';
import { boxText, convert, DEFAULT_TEX, OUT_SHOW, tabInfo } from './convert';
import type { TableModel } from './grid';

const model = (rows: string[][], extra: Partial<TableModel> = {}): TableModel => ({
  rows,
  merges: [],
  aligns: [],
  header: true,
  ...extra,
});
const merged = model(
  [
    ['a', ''],
    ['1', '2'],
  ],
  { merges: [{ r: 0, c: 0, rs: 1, cs: 2 }] },
);

describe('convert', () => {
  it('lists the LaTeX packages, and says when no column can use siunitx', () => {
    expect(convert(merged, 'latex', DEFAULT_TEX).note).toBe(
      'Needs \\usepackage{booktabs} in the preamble.',
    );
    expect(
      convert(model([['a'], ['x']]), 'latex', { ...DEFAULT_TEX, si: true, style: 'grid' }).note,
    ).toBe('No column holds only plain numbers (like 3.14 or -2), so none uses siunitx.');
  });

  it('says that formats without merged cells put the text in the top-left cell', () => {
    for (const tab of ['md', 'csv', 'tsv'] as const)
      expect(convert(merged, tab, DEFAULT_TEX).note).toBe(
        `${tabInfo(tab).label} can’t merge cells, so each merged cell’s text is in its top-left cell and the cells it covered are empty.`,
      );
    expect(convert(merged, 'html', DEFAULT_TEX).note).toBe('');
  });

  it('explains the JSON shape and the empty Markdown header', () => {
    expect(convert(model([['a'], ['1']]), 'json', DEFAULT_TEX).note).toBe(
      'One object per row, keyed by the header. Values are kept as text.',
    );
    expect(convert(model([['a']], { header: false }), 'json', DEFAULT_TEX).note).toMatch(
      /^One array per row/,
    );
    expect(convert(model([['a']], { header: false }), 'md', DEFAULT_TEX).note).toBe(
      'Markdown tables need a header row, so an empty one was added.',
    );
  });

  it('gives no text and no note for an empty table', () => {
    for (const tab of ['latex', 'md', 'html', 'csv', 'tsv', 'json'] as const)
      expect(convert(model([]), tab, DEFAULT_TEX)).toEqual({ text: '', note: '' });
  });
});

describe('boxText', () => {
  it('shows short output as it is', () => {
    expect(boxText('a\r\nb')).toEqual({ shown: 'a\r\nb', partial: false, note: '' });
  });

  it('cuts very long output at a line end and says so', () => {
    const line = 'x'.repeat(99) + '\r\n';
    const text = line.repeat(Math.ceil((OUT_SHOW * 1.5) / line.length));
    const box = boxText(text);
    expect(box.partial).toBe(true);
    expect(box.shown.length).toBeLessThan(OUT_SHOW + 200);
    expect(box.shown).not.toContain('\r');
    expect(box.shown).toMatch(
      /x\n\n… output cut here: the full table is 1\.5 million characters\./,
    );
    expect(box.note).toBe(
      'The output is 1.5 million characters, so the box shows only its beginning. Copy and Download give all of it.',
    );
  });
});
