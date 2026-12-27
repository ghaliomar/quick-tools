import { describe, expect, it } from 'vitest';
import {
  looksLikeLatex,
  newMacros,
  parseLatex,
  specAligns,
  stripComments,
  unescapeTex,
} from './latex';

describe('looksLikeLatex', () => {
  it('finds each environment with its \\end', () => {
    for (const env of ['tabular', 'tabular*', 'tabularx', 'longtable', 'array']) {
      expect(looksLikeLatex(`\\begin{${env}}{ll} a & b \\end{${env}}`), env).toBe(true);
    }
    expect(looksLikeLatex('\\begin{tabular}{ll} a & b')).toBe(false);
  });

  it('finds tables inside a group, a float or math', () => {
    expect(looksLikeLatex('{\\small \\begin{tabular}{l} a \\end{tabular}}')).toBe(true);
    expect(
      looksLikeLatex('\\begin{table}[h,t]\\caption{a, b}\\begin{tabular}{l} a \\end{tabular}'),
    ).toBe(true);
    expect(looksLikeLatex('A = \\left(\\begin{array}{cc} 1 & 2 \\end{array}\\right)')).toBe(true);
  });

  it('does not take a table quoted in a CSV or TSV cell for LaTeX', () => {
    expect(looksLikeLatex('name,"\\begin{tabular}{l} a \\end{tabular}",x')).toBe(false);
    expect(looksLikeLatex('name\t\\begin{tabular}{l} a \\end{tabular}')).toBe(false);
    expect(looksLikeLatex('"\\begin{tabular}{l} a \\end{tabular}",2')).toBe(false);
  });

  it('reads fields after the \\end as data when at least half the other lines match', () => {
    const table = '\\begin{tabular}{l} x \\end{tabular},1';
    // Two of four other lines hold one comma: exactly half, so it is data.
    expect(looksLikeLatex([table, 'b,2', 'c,3', 'plain', 'text'].join('\n'))).toBe(false);
    // Two of five: less than half, so it is LaTeX.
    expect(looksLikeLatex([table, 'b,2', 'c,3', 'plain', 'text', 'more'].join('\n'))).toBe(true);
    // One matching line is never enough.
    expect(looksLikeLatex([table, 'b,2'].join('\n'))).toBe(true);
  });

  it('reads a cheat sheet of snippets with fields after each as data', () => {
    const sheet = ['a,\\begin{tabular}{l} x \\end{tabular},1', 'b,c,2', 'd,e,3'].join('\n');
    expect(looksLikeLatex(sheet)).toBe(false);
    // A lone comma after the table, with no other lines like it, is not data.
    expect(looksLikeLatex('\\begin{tabular}{l} x \\end{tabular}, see above')).toBe(true);
  });
});

describe('specAligns', () => {
  it('reads the column types', () => {
    expect(specAligns('|l|c|r|')).toEqual(['l', 'c', 'r']);
    expect(specAligns('@{}lp{3cm}m{1cm}b{2cm}@{}')).toEqual(['l', 'l', 'l', 'l']);
    expect(specAligns('XS[table-format=2.1]sD{.}{.}{2}')).toEqual(['l', 'r', 'r', 'r']);
    expect(specAligns('w{c}{2cm}W{r}{1cm}w{x}{1cm}')).toEqual(['c', 'r', 'l']);
    expect(specAligns('LCR')).toEqual(['l', 'c', 'r']);
    expect(specAligns('>{\\bfseries}l<{x}!{:}r')).toEqual(['l', 'r']);
  });

  it('repeats *{n}{…}, nested too, and stops just past the column limit', () => {
    expect(specAligns('*{3}{c}l')).toEqual(['c', 'c', 'c', 'l']);
    expect(specAligns('*{2}{*{2}{r}l}')).toEqual(['r', 'r', 'l', 'r', 'r', 'l']);
    expect(specAligns('*{999999}{c}')).toHaveLength(16385);
  });

  it('skips the arguments of other column types', () => {
    expect(specAligns('L{3cm}Y')).toEqual(['l', 'l']);
  });
});

describe('stripComments', () => {
  it('removes % comments with their line break but keeps \\%', () => {
    expect(stripComments('a % note\nb \\% c')).toBe('a b \\% c');
  });
});

describe('unescapeTex', () => {
  it('undoes the usual escapes and keeps other commands as text', () => {
    const macros = newMacros();
    expect(unescapeTex('B\\_x \\& y~z \\textbackslash{}\\textless \\textbf{1}', macros)).toBe(
      'B_x & y z \\<\\textbf{1}',
    );
    expect(Object.keys(macros)).toEqual(['textbf']);
  });

  it('lists command names with digits first, as the page before the port did', () => {
    const macros = newMacros();
    unescapeTex('\\foo \\1 \\,', macros);
    expect(Object.keys(macros)).toEqual(['1', 'foo', ',']);
  });

  it('treats \\constructor as an unknown command', () => {
    const macros = newMacros();
    expect(unescapeTex('\\constructor', macros)).toBe('\\constructor');
    expect(Object.keys(macros)).toEqual(['constructor']);
  });
});

describe('parseLatex', () => {
  it('reads rows, alignments, the booktabs header and the style', () => {
    const t = parseLatex(
      '\\begin{tabular}{lrr}\n\\toprule\nName & Value \\\\\n\\midrule\nA & 1.5 \\\\\n\\bottomrule\n\\end{tabular}',
    );
    // The width comes from the rows; the spec's third column has no cells.
    expect(t.rows).toEqual([
      ['Name', 'Value'],
      ['A', '1.5'],
    ]);
    expect(t.aligns).toEqual(['l', 'r', 'r']);
    expect(t.header).toBe(true);
    expect(t.headCount).toBe(1);
    expect(t.style).toBe('booktabs');
    expect(t.env).toBe('tabular');
  });

  it('takes a grid header from an \\hline that is not repeated after the next row', () => {
    const t = parseLatex(
      '\\begin{tabular}{|l|l|}\\hline a & b \\\\ \\hline 1 & 2 \\\\ 3 & 4 \\\\ \\hline\\end{tabular}',
    );
    expect(t.header).toBe(true);
    expect(t.style).toBe('grid');
    const ruled = parseLatex(
      '\\begin{tabular}{|l|}\\hline a \\\\ \\hline 1 \\\\ \\hline 3 \\\\ \\hline\\end{tabular}',
    );
    expect(ruled.header).toBeNull();
  });

  it('says there is no header for booktabs without a \\midrule', () => {
    const t = parseLatex(
      '\\begin{tabular}{ll}\\toprule a & b \\\\ 1 & 2 \\\\ \\bottomrule\\end{tabular}',
    );
    expect(t.header).toBe(false);
  });

  it('reads the float, caption and label', () => {
    const t = parseLatex(
      '\\begin{table}[ht]\\centering\\caption[Short]{Values \\& more}\\label{tab:v}\n\\begin{tabular}{c}x\\\\\\end{tabular}\\end{table}',
    );
    expect(t).toMatchObject({ float: true, caption: 'Values & more', label: 'tab:v' });
    expect(t.rows).toEqual([['x']]);
  });

  it('reads tabular* and tabularx width arguments', () => {
    expect(parseLatex('\\begin{tabular*}{\\textwidth}{lr} a & b \\end{tabular*}').aligns).toEqual([
      'l',
      'r',
    ]);
    expect(parseLatex('\\begin{tabularx}{\\linewidth}{lX} a & b \\end{tabularx}').aligns).toEqual([
      'l',
      'l',
    ]);
  });

  it('turns \\multicolumn and \\multirow into merged cells', () => {
    const t = parseLatex(
      '\\begin{tabular}{lll}\\multirow{2}{*}{A} & \\multicolumn{2}{c}{B} \\\\ & x & y \\\\\\end{tabular}',
    );
    expect(t.rows).toEqual([
      ['A', 'B', ''],
      ['', 'x', 'y'],
    ]);
    expect(t.merges).toEqual([
      { r: 0, c: 0, rs: 2, cs: 1 },
      { r: 0, c: 1, rs: 1, cs: 2 },
    ]);
  });

  it('reads \\multirow with optional arguments, a bare width and in either nesting', () => {
    const t = parseLatex(
      '\\begin{tabular}{ll}\\multicolumn{2}{c}{\\multirow[t]{2}[1]{=}[2pt]{M}} \\\\ \\multicolumn{2}{c}{} \\\\\\end{tabular}',
    );
    expect(t.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 2 }]);
    expect(t.rows[0]?.[0]).toBe('M');
  });

  it('reads an upward \\multirow{-n}', () => {
    const t = parseLatex(
      '\\begin{tabular}{ll} & a \\\\ \\multirow{-2}{*}{U} & b \\\\\\end{tabular}',
    );
    expect(t.rows).toEqual([
      ['U', 'a'],
      ['', 'b'],
    ]);
    expect(t.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 1 }]);
  });

  it('keeps text written under a \\multirow and ends the \\multirow above it', () => {
    const t = parseLatex(
      '\\begin{tabular}{ll}\\multirow{3}{*}{A} & 1 \\\\ \\cellcolor{gray} & 2 \\\\ B & 3 \\\\\\end{tabular}',
    );
    expect(t.rows.map((r) => r[0])).toEqual(['A', '', 'B']);
    expect(t.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 1 }]);
  });

  it('keeps a tabular nested in a cell in that cell', () => {
    const t = parseLatex(
      '\\begin{tabular}{ll} a & \\begin{tabular}{c} x \\\\ y \\end{tabular} \\\\ 1 & 2 \\end{tabular}',
    );
    expect(t.rows).toEqual([
      ['a', '\\begin{tabular}{c} x \\\\ y \\end{tabular}'],
      ['1', '2'],
    ]);
  });

  it('reads longtable heads and feet: repeated head and "continued" foot left out', () => {
    const t = parseLatex(
      [
        '\\begin{longtable}{ll}',
        '\\caption{Long} \\\\',
        'K & V \\\\ \\midrule \\endfirsthead',
        'K & V \\\\ \\midrule \\endhead',
        'continued \\\\ \\endfoot',
        'last foot \\\\ \\endlastfoot',
        'a & 1 \\\\',
        '\\end{longtable}',
      ].join('\n'),
    );
    expect(t.rows).toEqual([
      ['K', 'V'],
      ['a', '1'],
      ['last foot', ''],
    ]);
    expect(t.header).toBe(true);
    expect(t.caption).toBe('Long');
  });

  it('ignores comments and rules, and keeps empty rows ended by \\\\', () => {
    const t = parseLatex(
      '\\begin{tabular}{l} a % b & c\n \\\\ \\\\ \\hline z \\\\[2pt] \\end{tabular}',
    );
    expect(t.rows).toEqual([['a'], [''], ['z']]);
  });

  it('lists other commands, without \\multicolumn and \\multirow', () => {
    const t = parseLatex(
      '\\begin{tabular}{ll}\\textbf{a} & \\multicolumn{1}{c}{\\emph{b}} \\\\\\end{tabular}',
    );
    expect(t.macros).toEqual(['textbf', 'emph']);
  });

  it('notes siunitx S columns', () => {
    expect(parseLatex('\\begin{tabular}{lS[table-format=1.2]} a & 1 \\end{tabular}').siunitx).toBe(
      true,
    );
    expect(parseLatex('\\begin{tabular}{l>{\\S}l} a & 1 \\end{tabular}').siunitx).toBe(false);
  });

  it('splits \\verb|&| at the & (a known limitation)', () => {
    // \verb is not read: its & still separates cells, as in the page before the port, so the
    // row gets three cells instead of two.
    const t = parseLatex('\\begin{tabular}{ll} \\verb|&| & x \\\\\\end{tabular}');
    expect(t.rows).toEqual([['\\verb|', '|', 'x']]);
  });

  it('returns no rows without an environment', () => {
    expect(parseLatex('no table here').rows).toEqual([]);
  });
});
