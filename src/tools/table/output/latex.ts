// LaTeX output: a tabular with booktabs rules or a full grid.

import { aligns, PLAIN_NUM, siFormat } from '../columns';
import { headRows, spanGrid, width, type Merge, type TableModel } from '../grid';
import { len, pad } from './pad';

export type LatexStyle = 'booktabs' | 'grid';

export interface LatexOptions {
  style?: LatexStyle;
  /** Escape special characters; on unless false. */
  escape?: boolean;
  siunitx?: boolean;
  float?: boolean;
  caption?: string;
  label?: string;
}

export interface LatexOutput {
  text: string;
  /** Packages the output needs. */
  packages: string[];
  /** Columns written as siunitx S columns. */
  siCols: number[];
}

const TEX: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  // In LaTeX's default OT1 font encoding these print as other glyphs unless written as commands.
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
};

/** Turns `& % $ # _ { } ~ ^ \ < > |` into commands that print them. */
export function escTex(s: string): string {
  return s.replace(/[\\&%$#_{}~^<>|]/g, (c) => TEX[c] ?? c);
}

interface OutCell {
  text: string;
  c: number;
  span: number;
}

export function toLatex(model: TableModel, opt: LatexOptions = {}): LatexOutput {
  const w = width(model);
  if (!w) return { text: '', packages: [], siCols: [] };
  const al = aligns(model);
  const esc = opt.escape === false ? (s: string) => s : escTex;
  const grid = opt.style === 'grid';
  const si: number[] = [];
  const isSi = (c: number) => si.includes(c);
  const specs = al.map((a, c) => {
    const f = opt.siunitx ? siFormat(model, c) : null;
    if (f) {
      si.push(c);
      return `S[table-format=${f}]`;
    }
    return a;
  });
  const sg = spanGrid(model);
  const merges = model.merges;
  const multirow = merges.some((m) => m.rs > 1);
  const hr = headRows(model);
  // Column spec for a \multicolumn starting at column c in row ri: headings spanning several
  // columns are centered; S columns cannot hold one, so they use c too.
  const mcSpec = (c: number, ri: number) => {
    const a = isSi(c) || ri < hr ? 'c' : (al[c] ?? 'l');
    return grid ? (c === 0 ? '|' : '') + a + '|' : a;
  };
  const cellText = (s: string, ri: number, c: number) => {
    let t = esc(s.replace(/\n+/g, ' '));
    // In S columns, anything that is not a number (headers, notes) must be braced.
    if (isSi(c) && t !== '' && (ri < hr || !PLAIN_NUM.test(s))) t = '{' + t + '}';
    return t;
  };
  // Each row as output cells: a merged cell is written once, as \multicolumn or \multirow;
  // rows under a \multirow get an empty cell (or an empty \multicolumn of the same width)
  // where it hangs down.
  const cells: OutCell[][] = model.rows.map((r, ri) => {
    const outCells: OutCell[] = [];
    for (let c = 0; c < w;) {
      const e = sg[ri]?.[c];
      if (e?.a) {
        const m = e.a;
        let t = cellText(r[c] ?? '', ri, c);
        if (m.rs > 1) {
          t = `\\multirow{${m.rs}}{*}{${isSi(c) ? t.replace(/^\{([\s\S]*)\}$/, '$1') : t}}`;
          if (isSi(c) && m.cs === 1) t = '{' + t + '}';
        }
        if (m.cs > 1) t = `\\multicolumn{${m.cs}}{${mcSpec(c, ri)}}{${t}}`;
        outCells.push({ text: t, c, span: m.cs });
        c += m.cs;
      } else if (e?.cov) {
        const cm = e.cov;
        // Only reached in rows below the anchor (columns right of an anchor are skipped above).
        outCells.push({
          text: cm.cs > 1 ? `\\multicolumn{${cm.cs}}{${mcSpec(c, ri)}}{}` : '',
          c,
          span: cm.cs,
        });
        c += cm.cs;
      } else {
        outCells.push({ text: cellText(r[c] ?? '', ri, c), c, span: 1 });
        c++;
      }
    }
    // After \\, \toprule or \midrule, LaTeX reads a [ (even on the next line) as their optional
    // argument and \\ takes a * too: an empty group first keeps them in the cell.
    const first = outCells[0];
    if (first && /^[*[]/.test(first.text)) first.text = '{}' + first.text;
    return outCells;
  });
  const cw: number[] = [];
  for (const r of cells)
    for (const x of r) if (x.span === 1) cw[x.c] = Math.max(cw[x.c] ?? 0, len(x.text));
  const ind = opt.float ? '    ' : '  ';
  const line = (r: OutCell[]) =>
    ind +
    r
      .map((x, i) => (i === r.length - 1 || x.span > 1 ? x.text : pad(x.text, cw[x.c] ?? 0, 'l')))
      .join(' & ')
      .replace(/\s+$/, '') +
    ' \\\\';
  // crossedAt[i][j]: a \multirow crosses the boundary between rows i and i+1 in column j.
  const crossedAt: boolean[][] = [];
  for (const m of merges) {
    for (let i = m.r; i < m.r + m.rs - 1; i++) {
      const row = crossedAt[i] ?? (crossedAt[i] = []);
      for (let j = m.c; j < m.c + m.cs; j++) row[j] = true;
    }
  }
  // A rule between row i and i+1: full width, or only the column ranges no \multirow crosses.
  const ruleAfter = (i: number, full: string, part: string) => {
    const crossed = crossedAt[i];
    if (!crossed) return ind + full;
    const segs: string[] = [];
    let start = -1;
    for (let j = 0; j <= w; j++) {
      const open = j < w && !crossed[j];
      if (open && start < 0) start = j;
      if (!open && start >= 0) {
        segs.push(`${part}{${start + 1}-${j}}`);
        start = -1;
      }
    }
    return segs.length ? ind + segs.join(' ') : null;
  };
  const body: string[] = [];
  const rule = (text: string | null) => {
    if (text) body.push(text);
  };
  if (grid) {
    rule(ind + '\\hline');
    cells.forEach((r, i) => {
      body.push(line(r));
      rule(i === cells.length - 1 ? ind + '\\hline' : ruleAfter(i, '\\hline', '\\cline'));
    });
  } else {
    // booktabs: a header spread over several rows by merged cells gets a \cmidrule under each
    // group heading (a cell merged across columns) and the \midrule after its last row.
    rule(ind + '\\toprule');
    const endsAt: Merge[][] = []; // the merges across columns that end in each header row
    for (const m of merges) {
      const last = m.r + m.rs - 1;
      if (m.cs > 1 && last < hr - 1) (endsAt[last] ?? (endsAt[last] = [])).push(m);
    }
    cells.forEach((r, i) => {
      body.push(line(r));
      if (i < hr - 1) {
        const groups = [...(endsAt[i] ?? [])]
          .sort((a, b) => a.c - b.c)
          .map((m) => `\\cmidrule(lr){${m.c + 1}-${m.c + m.cs}}`);
        if (groups.length) rule(ind + groups.join(' '));
      } else if (i === hr - 1 && i < cells.length - 1)
        rule(ruleAfter(i, '\\midrule', '\\cmidrule'));
    });
    rule(ind + '\\bottomrule');
  }
  const spec = grid ? '|' + specs.join('|') + '|' : specs.join(' ');
  const out: string[] = [];
  const tind = opt.float ? '  ' : '';
  if (opt.float) {
    out.push('\\begin{table}[htbp]', '  \\centering');
    if (opt.caption) out.push(`  \\caption{${esc(opt.caption)}}`);
    // A label cannot hold \ { } % or # (they break \label and \ref): left out while escaping.
    const label = opt.escape === false ? opt.label : (opt.label ?? '').replace(/[\\{}%#]/g, '');
    if (label) out.push(`  \\label{${label}}`);
  }
  // Pushed one by one: spreading a body of millions of lines would overflow the stack.
  out.push(`${tind}\\begin{tabular}{${spec}}`);
  for (const l of body) out.push(l);
  out.push(`${tind}\\end{tabular}`);
  if (opt.float) out.push('\\end{table}');
  const packages: string[] = [];
  if (!grid) packages.push('booktabs');
  if (multirow) packages.push('multirow');
  if (si.length) packages.push('siunitx');
  return { text: out.join('\n') + '\n', packages, siCols: si };
}
