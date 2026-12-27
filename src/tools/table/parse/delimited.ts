// Delimited text: tab, comma, semicolon and pipe separated.

export type Delimiter = 'tab' | 'comma' | 'semicolon' | 'pipe';

export const DELIMS: Record<Delimiter, string> = {
  tab: '\t',
  comma: ',',
  semicolon: ';',
  pipe: '|',
};

/** A row of fields; `quoted` when one of them was quoted. */
export type DelimitedRow = string[] & { quoted?: boolean };

/**
 * RFC 4180 style parsing, which also reads the quoting Excel and Google Sheets use when copying
 * cells (a cell with a tab, line break or quote is wrapped in quotes).
 *
 * A quote opens a quoted cell only at the start of the cell, and counts as quoting only when
 * the closing quote is followed by the delimiter or the end of the line. Otherwise, as in
 * `"best", but slow` typed into a tab-separated table, the cell is read literally.
 */
export function parseDelimited(text: string, delim: string): DelimitedRow[] {
  const rows: DelimitedRow[] = [];
  let row: DelimitedRow = [];
  let field = '';
  let i = 0;
  const n = text.length;
  let inQ = false;
  let qStart = -1;
  let literal = false;
  let quoted = false;
  const endOfCell = (j: number) =>
    j >= n || text[j] === delim || text[j] === '\r' || text[j] === '\n';
  // Not real quoting after all: read this cell again from its opening quote, literally.
  const backtrack = () => {
    inQ = false;
    literal = true;
    field = '';
    i = qStart;
  };
  const endRow = () => {
    if (quoted) row.quoted = true;
    rows.push(row);
    row = [];
    quoted = false;
  };
  for (;;) {
    while (i < n) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          if (endOfCell(i + 1)) {
            inQ = false;
            quoted = true;
            i++;
            continue;
          }
          backtrack();
          continue;
        }
        field += ch;
        i++;
        continue;
      }
      if (ch === '"' && !literal && qStart < 0 && field.trim() === '') {
        inQ = true;
        qStart = i;
        field = '';
        i++;
        continue;
      }
      if (ch === delim) {
        row.push(field);
        field = '';
        qStart = -1;
        literal = false;
        i++;
        continue;
      }
      if (ch === '\r' || ch === '\n') {
        row.push(field);
        endRow();
        field = '';
        qStart = -1;
        literal = false;
        i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
        continue;
      }
      field += ch;
      i++;
    }
    if (!inQ) break;
    backtrack(); // a quote that is never closed
  }
  if (field !== '' || row.length || quoted) {
    row.push(field);
    endRow();
  }
  return rows;
}

/**
 * Delimited rows without truly empty lines (one empty cell). Rows of empty cells, which come
 * from spreadsheets, and a quoted empty field (`""`) are kept.
 */
export function parseDsv(text: string, delim: string): DelimitedRow[] {
  return parseDelimited(text, delim).filter(
    (r) => r.quoted || !(r.length === 1 && r[0]?.trim() === ''),
  );
}

/**
 * The delimiter that splits most rows into the same number (more than 1) of cells. Ties go to
 * the first in this order: tab (what spreadsheets copy), semicolon (European CSV, where commas
 * are decimal marks), comma, pipe.
 */
export function detectDelimiter(text: string): Delimiter {
  // A sample: the first 20,000 characters, or the first three lines if they are longer.
  let end = text.length;
  if (end > 20000) {
    let nl = -1;
    for (let k = 0; k < 3 && (nl = text.indexOf('\n', nl + 1)) >= 0; k++);
    end = nl < 0 ? text.length : Math.max(20000, nl);
  }
  const sample = text.slice(0, end);
  let best: { key: Delimiter; score: number } | null = null;
  for (const key of ['tab', 'semicolon', 'comma', 'pipe'] as const) {
    if (!sample.includes(DELIMS[key])) continue;
    const rows = parseDsv(sample, DELIMS[key]).slice(0, 100);
    if (sample.length < text.length) rows.pop(); // the last sampled row may be cut off
    if (!rows.length) continue;
    const counts = new Map<number, number>();
    let mode = 0;
    let freq = 0;
    for (const r of rows) {
      const count = (counts.get(r.length) ?? 0) + 1;
      counts.set(r.length, count);
      if (count > freq) {
        freq = count;
        mode = r.length;
      }
    }
    if (mode < 2) continue;
    const score = freq / rows.length;
    if (!best || score > best.score + 0.1) best = { key, score };
  }
  return best ? best.key : 'tab';
}

/** Lines such as `| a | b |` split on `|` leave an empty first and last cell: drop them. */
export function stripOuterEmpty(rows: string[][]): void {
  if (!rows.length) return;
  const first = rows.every((r) => r.length > 1 && r[0]?.trim() === '');
  const last = rows.every((r) => r.length > 1 && r[r.length - 1]?.trim() === '');
  for (const r of rows) {
    if (first) r.shift();
    if (last) r.pop();
  }
}
