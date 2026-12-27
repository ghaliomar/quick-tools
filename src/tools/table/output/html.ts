// HTML output: a <table> with <thead>, colspan and rowspan, and inline text-align.

import { aligns } from '../columns';
import { headRows, spanGrid, width, type Merge, type TableModel } from '../grid';

const HTML_ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export function escHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => HTML_ESC[c] ?? c).replace(/\n/g, '<br>');
}

export function toHtml(model: TableModel): string {
  const w = width(model);
  if (!w) return '';
  const al = aligns(model);
  const sg = spanGrid(model);
  const cell = (tag: 'th' | 'td', s: string, i: number, m: Merge | undefined) => {
    // A heading over several columns is centered and labels that column group.
    const a = tag === 'th' && m && m.cs > 1 ? 'c' : al[i];
    const style =
      a === 'r' ? ' style="text-align: right"' : a === 'c' ? ' style="text-align: center"' : '';
    const span =
      (m && m.cs > 1 ? ` colspan="${m.cs}"` : '') + (m && m.rs > 1 ? ` rowspan="${m.rs}"` : '');
    const scope = tag === 'th' && m ? ` scope="${m.cs > 1 ? 'colgroup' : 'col'}"` : '';
    return `      <${tag}${span}${scope}${style}>${escHtml(s)}</${tag}>`;
  };
  const row = (r: string[], ri: number, tag: 'th' | 'td') => {
    const out = ['    <tr>'];
    r.forEach((s, i) => {
      const e = sg[ri]?.[i];
      if (e?.cov) return;
      out.push(cell(tag, s, i, e?.a));
    });
    out.push('    </tr>');
    return out;
  };
  const out = ['<table>'];
  const hr = headRows(model);
  if (hr) {
    out.push('  <thead>');
    model.rows.slice(0, hr).forEach((r, i) => out.push(...row(r, i, 'th')));
    out.push('  </thead>');
  }
  if (model.rows.length > hr) {
    out.push('  <tbody>');
    model.rows.slice(hr).forEach((r, i) => out.push(...row(r, hr + i, 'td')));
    out.push('  </tbody>');
  }
  out.push('</table>');
  return out.join('\n') + '\n';
}
