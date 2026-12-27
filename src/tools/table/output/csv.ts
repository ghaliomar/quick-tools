// CSV output, per RFC 4180.

import { width, type TableModel } from '../grid';

/** CRLF between records; fields with a comma, quote or line break quoted, quotes doubled. */
export function toCsv(model: Pick<TableModel, 'rows'>): string {
  if (!width(model)) return '';
  return (
    model.rows
      .map((r) => {
        if (r.length === 1 && r[0] === '') return '""'; // an empty one-column row, not a blank line
        return r.map((s) => (/[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)).join(',');
      })
      .join('\r\n') + '\r\n'
  );
}
