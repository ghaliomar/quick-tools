import { describe, expect, it } from 'vitest';
import type { TableModel } from '../grid';
import { escTex, toLatex } from './latex';

const model = (rows: string[][], extra: Partial<TableModel> = {}): TableModel => ({
  rows,
  merges: [],
  aligns: [],
  header: true,
  ...extra,
});

describe('escTex', () => {
  it('escapes every special character', () => {
    expect(escTex('& % $ # _ { } ~ ^ \\ < > |')).toBe(
      '\\& \\% \\$ \\# \\_ \\{ \\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{} \\textless{} \\textgreater{} \\textbar{}',
    );
  });
});

describe('toLatex', () => {
  it('writes booktabs rules and lists the package', () => {
    const r = toLatex(
      model([
        ['Name', 'Value'],
        ['a_1', '2'],
      ]),
    );
    expect(r.text).toBe(
      [
        '\\begin{tabular}{l r}',
        '  \\toprule',
        '  Name & Value \\\\',
        '  \\midrule',
        '  a\\_1 & 2 \\\\',
        '  \\bottomrule',
        '\\end{tabular}',
        '',
      ].join('\n'),
    );
    expect(r.packages).toEqual(['booktabs']);
  });

  it('writes a full grid, with \\cline where a \\multirow crosses a rule', () => {
    const r = toLatex(
      model(
        [
          ['A', 'x'],
          ['', 'y'],
        ],
        { header: false, merges: [{ r: 0, c: 0, rs: 2, cs: 1 }] },
      ),
      { style: 'grid' },
    );
    expect(r.text).toBe(
      [
        '\\begin{tabular}{|l|l|}',
        '  \\hline',
        '  \\multirow{2}{*}{A} & x \\\\',
        '  \\cline{2-2}',
        '                     & y \\\\',
        '  \\hline',
        '\\end{tabular}',
        '',
      ].join('\n'),
    );
    expect(r.packages).toEqual(['multirow']);
  });

  it('puts \\cmidrule(lr) under group headings of a header over several rows', () => {
    const r = toLatex(
      model(
        [
          ['Name', 'Scores', ''],
          ['', 'T1', 'T2'],
          ['Ada', '90', '95'],
        ],
        {
          merges: [
            { r: 0, c: 0, rs: 2, cs: 1 },
            { r: 0, c: 1, rs: 1, cs: 2 },
          ],
        },
      ),
    );
    expect(r.text).toContain('\\multicolumn{2}{c}{Scores} \\\\\n  \\cmidrule(lr){2-3}\n');
    expect(r.text).toContain('T2 \\\\\n  \\midrule\n');
  });

  it('turns columns of plain numbers into siunitx S columns and braces the rest', () => {
    const r = toLatex(
      model([
        ['Name', 'Value'],
        ['a', '1.5'],
        ['b', '-12'],
      ]),
      { siunitx: true },
    );
    expect(r.text).toContain('\\begin{tabular}{l S[table-format=-2.1]}');
    expect(r.text).toContain('Name & {Value} \\\\');
    expect(r.siCols).toEqual([1]);
    expect(r.packages).toEqual(['booktabs', 'siunitx']);
  });

  it('leaves cells as written with escaping off', () => {
    expect(toLatex(model([['$x^2$']], { header: false }), { escape: false }).text).toContain(
      '  $x^2$ \\\\',
    );
  });

  it('writes a table float with caption and label, dropping what \\label cannot hold', () => {
    const r = toLatex(model([['a']]), {
      float: true,
      caption: 'A & B',
      label: 'tab:{x}#1',
    });
    expect(r.text.split('\n').slice(0, 5)).toEqual([
      '\\begin{table}[htbp]',
      '  \\centering',
      '  \\caption{A \\& B}',
      '  \\label{tab:x1}',
      '  \\begin{tabular}{l}',
    ]);
    expect(r.text.endsWith('  \\end{tabular}\n\\end{table}\n')).toBe(true);
  });

  it('puts {} before a row that starts with [ or *', () => {
    expect(toLatex(model([['[1]'], ['*']], { header: false })).text).toContain(
      '  {}[1] \\\\\n  {}* \\\\',
    );
  });

  it('writes line breaks in cells as spaces', () => {
    expect(toLatex(model([['a\nb']], { header: false })).text).toContain('  a b \\\\');
  });

  it('gives nothing for an empty table', () => {
    expect(toLatex(model([]))).toEqual({ text: '', packages: [], siCols: [] });
  });
});
