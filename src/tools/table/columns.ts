// Column analysis: alignment and siunitx formats from the cells below the header.

import { headRows, width, type Align, type TableModel } from './grid';

const LOOSE_NUM = /^[+\-\u2212]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** A number as people write them: signs, currency, percent, thousands separators, (negatives). */
export function isLooseNumber(s: string): boolean {
  const t = s.replace(/^\((.*)\)$/, '$1').replace(/[$€£¥%\s,\u00a0\u202f]/g, '');
  return t !== '' && LOOSE_NUM.test(t);
}

/** A plain number such as 3.14 or -2, the only kind siunitx S columns take as is. */
export const PLAIN_NUM = /^[+-]?(\d+)(?:\.(\d+))?$/;

function columnCells(model: TableModel, c: number): string[] {
  return model.rows
    .slice(headRows(model))
    .map((r) => r[c] ?? '')
    .filter((s) => s !== '');
}

/** Right for a column of numbers, left otherwise. */
export function autoAlign(model: TableModel, c: number): Align {
  const cells = columnCells(model, c);
  return cells.length && cells.every(isLooseNumber) ? 'r' : 'l';
}

/** siunitx `table-format` for a column of plain numbers, or null when the column is not one. */
export function siFormat(model: TableModel, c: number): string | null {
  const cells = columnCells(model, c);
  if (!cells.length) return null;
  let ints = 1;
  let decs = 0;
  let sign = false;
  for (const cell of cells) {
    const m = PLAIN_NUM.exec(cell);
    if (!m) return null;
    if (/^[+-]/.test(cell)) sign = true;
    ints = Math.max(ints, (m[1] ?? '').length);
    decs = Math.max(decs, m[2] ? m[2].length : 0);
  }
  return (sign ? '-' : '') + ints + (decs ? '.' + decs : '');
}

/** Final alignment per column: the page's override, then the input's alignment, then auto. */
export function aligns(model: TableModel): Align[] {
  const out: Align[] = [];
  for (let c = 0; c < width(model); c++) {
    out.push(model.override?.[c] || model.aligns[c] || autoAlign(model, c));
  }
  return out;
}
