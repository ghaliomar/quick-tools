// Markdown output (GitHub style), with alignment colons and padded columns.

import { aligns } from '../columns';
import { width, type TableModel } from '../grid';
import { len, pad } from './pad';

/**
 * Pipes escaped; line breaks as `<br>`, and text that reads as a `<br>` tag escaped as `\<br>`,
 * with the backslashes right before either doubled (see `mdBreaks`, which reads them back).
 */
export function escMd(s: string): string {
  s = s.replace(/\|/g, '\\|');
  const re = /<br[^\S\n]*\/?>|\n/gi;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    let k = m.index;
    while (k > last && s[k - 1] === '\\') k--;
    out += s.slice(last, m.index) + s.slice(k, m.index) + (m[0] === '\n' ? '<br>' : '\\' + m[0]);
    last = m.index + m[0].length;
  }
  return out + s.slice(last);
}

/** Markdown needs a header row: without one, an empty one is written. */
export function toMarkdown(model: TableModel): string {
  const w = width(model);
  if (!w) return '';
  const al = aligns(model);
  const rows = model.rows.map((r) => r.map(escMd));
  const first = rows[0] ?? [];
  const head = model.header ? first : first.map(() => '');
  const body = model.header ? rows.slice(1) : rows;
  const cw: number[] = [];
  for (const r of [head, ...body]) r.forEach((c, i) => (cw[i] = Math.max(cw[i] ?? 0, len(c))));
  const widths = cw.map((x) => Math.max(x, 3));
  const line = (r: string[]) =>
    '| ' + r.map((c, i) => pad(c, widths[i] ?? 3, al[i])).join(' | ') + ' |';
  const sep =
    '| ' +
    widths
      .map((n, i) =>
        al[i] === 'c'
          ? ':' + '-'.repeat(n - 2) + ':'
          : al[i] === 'r'
            ? '-'.repeat(n - 1) + ':'
            : '-'.repeat(n),
      )
      .join(' | ') +
    ' |';
  return [line(head), sep, ...body.map(line)].join('\n') + '\n';
}
