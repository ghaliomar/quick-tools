// JSON output.

import { headRows, spanGrid, width, type TableModel } from '../grid';

/** Object keys from the header row: empty ones become "Column N", repeats get " (2)", " (3)"… */
export function jsonKeys(head: readonly string[]): string[] {
  const used = new Set<string>();
  const next = new Map<string, number>(); // the suffix to try next for a name
  return head.map((h, i) => {
    const base = h.replace(/\s+/g, ' ').trim() || `Column ${i + 1}`;
    let key = base;
    let n = next.get(base) ?? 2;
    while (used.has(key)) key = `${base} (${n++})`;
    if (key !== base) next.set(base, n);
    used.add(key);
    return key;
  });
}

/**
 * With a header row, an array of objects keyed by header; without, an array of arrays. Values
 * stay strings, so "007" or "1,5" come out as written. A header spread over several rows by
 * merged cells gives keys such as "Group / A".
 */
export function toJson(model: TableModel): string {
  const w = width(model);
  if (!w) return '';
  if (!model.header) return JSON.stringify(model.rows, null, 2) + '\n';
  const hr = headRows(model);
  const sg = spanGrid(model);
  const names: string[] = [];
  for (let c = 0; c < w; c++) {
    const parts: string[] = [];
    for (let r = 0; r < hr; r++) {
      const e = sg[r]?.[c];
      let t = (e?.cov ? model.rows[e.cov.r]?.[e.cov.c] : model.rows[r]?.[c]) ?? '';
      t = t.replace(/\s+/g, ' ').trim();
      if (t && parts[parts.length - 1] !== t) parts.push(t);
    }
    names.push(parts.join(' / '));
  }
  const keys = jsonKeys(names).map((k) => '    ' + JSON.stringify(k) + ': ');
  // Written by hand: a JavaScript object would put keys such as "2024" first, out of column
  // order, and "__proto__" would need care too.
  const body = model.rows.slice(hr);
  if (!body.length) return '[]\n';
  return (
    '[\n' +
    body
      .map((r) => '  {\n' + keys.map((k, i) => k + JSON.stringify(r[i])).join(',\n') + '\n  }')
      .join(',\n') +
    '\n]\n'
  );
}
