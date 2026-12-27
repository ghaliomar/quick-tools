// TSV output.

import { width, type TableModel } from '../grid';

/**
 * Tab-separated, quoted the way Excel and Google Sheets write and read back on paste: a field
 * with a tab, line break or quote is wrapped in quotes, with quotes doubled.
 */
export function toTsv(model: Pick<TableModel, 'rows'>): string {
  if (!width(model)) return '';
  return (
    model.rows
      .map((r) => {
        if (r.length === 1 && r[0] === '') return '""';
        return r
          .map((s) => (/[\t\r\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s))
          .join('\t');
      })
      .join('\n') + '\n'
  );
}
