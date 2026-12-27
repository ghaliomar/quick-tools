// Excel sheets as Arrow tables, so DuckDB can take them without its excel extension. The first
// row is the header when it holds only text; each column gets the type all its values share.
import {
  Bool,
  DateDay,
  Field,
  Float64,
  Int32,
  makeData,
  RecordBatch,
  Schema,
  Struct,
  Table,
  TimestampMillisecond,
  Utf8,
  type DataType,
} from 'apache-arrow';

/** A cell as read-excel-file gives it. */
export type Cell = string | number | boolean | Date | null;

export type ColumnKind = 'integer' | 'number' | 'boolean' | 'date' | 'timestamp' | 'text';

export interface SheetColumn {
  name: string;
  kind: ColumnKind;
  values: (string | number | boolean | Date | null)[];
}

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD`, with ` HH:MM:SS` when the time is not midnight (UTC). */
function dateCellText(d: Date): string {
  const iso = d.toISOString();
  const time = iso.slice(11, 19);
  return time === '00:00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
}

function kindOf(values: readonly Cell[]): ColumnKind {
  let kind: ColumnKind | null = null;
  const merge = (k: ColumnKind) => {
    if (kind === null || kind === k) return k;
    if ((kind === 'integer' && k === 'number') || (kind === 'number' && k === 'integer'))
      return 'number';
    if ((kind === 'date' && k === 'timestamp') || (kind === 'timestamp' && k === 'date'))
      return 'timestamp';
    return 'text';
  };
  for (const v of values) {
    if (v === null || v === '') continue;
    let k: ColumnKind;
    if (typeof v === 'number')
      k = Number.isInteger(v) && Math.abs(v) <= 2_147_483_647 ? 'integer' : 'number';
    else if (typeof v === 'boolean') k = 'boolean';
    else if (v instanceof Date) k = v.getTime() % DAY_MS === 0 ? 'date' : 'timestamp';
    else k = 'text';
    kind = merge(k);
    if (kind === 'text') break;
  }
  return kind ?? 'text';
}

function textOf(v: Cell): string | null {
  if (v === null) return null;
  if (v instanceof Date) return dateCellText(v);
  return String(v);
}

/** Column names as DuckDB gives them for CSV files: `column0`… for blanks, `_1`… for repeats. */
export function headerNames(cells: readonly Cell[], width: number): string[] {
  const names: string[] = [];
  const used = new Set<string>();
  for (let i = 0; i < width; i++) {
    const cell = cells[i];
    const raw = cell === null || cell === undefined ? '' : (textOf(cell) ?? '').trim();
    let name = raw || `column${i}`;
    if (used.has(name.toLowerCase())) {
      let n = 1;
      while (used.has(`${name}_${n}`.toLowerCase())) n++;
      name = `${name}_${n}`;
    }
    used.add(name.toLowerCase());
    names.push(name);
  }
  return names;
}

/** The columns of a sheet, or null for an empty one. */
export function sheetColumns(rows: readonly (readonly Cell[])[]): SheetColumn[] | null {
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (width === 0 || rows.length === 0) return null;
  const first = rows[0] ?? [];
  const header =
    first.some((c) => c !== null && c !== '') &&
    first.every((c) => c === null || typeof c === 'string') &&
    rows.length > 1;
  const names = header
    ? headerNames(first, width)
    : headerNames(
        Array.from({ length: width }, () => null),
        width,
      );
  const body = header ? rows.slice(1) : rows;
  return names.map((name, c) => {
    const cells = body.map((r) => (r[c] === undefined ? null : (r[c] as Cell)));
    const kind = kindOf(cells);
    const values = cells.map((v): SheetColumn['values'][number] => {
      if (v === null || v === '') return kind === 'text' ? (v === '' ? '' : null) : null;
      return kind === 'text' ? textOf(v) : v;
    });
    return { name, kind, values };
  });
}

function arrowType(kind: ColumnKind): DataType {
  switch (kind) {
    case 'integer':
      return new Int32();
    case 'number':
      return new Float64();
    case 'boolean':
      return new Bool();
    case 'date':
      return new DateDay();
    case 'timestamp':
      return new TimestampMillisecond();
    case 'text':
      return new Utf8();
  }
}

/**
 * One column as Arrow data, built from typed arrays. Arrow's builders make their null checks
 * with `Function()`, which the page's content security policy does not allow.
 */
function columnData(column: SheetColumn) {
  const type = arrowType(column.kind);
  const length = column.values.length;
  const nullBitmap = new Uint8Array(Math.ceil(length / 8));
  let nullCount = 0;
  column.values.forEach((v, i) => {
    if (v === null) nullCount += 1;
    else nullBitmap[i >> 3] = (nullBitmap[i >> 3] ?? 0) | (1 << (i & 7));
  });
  const base = { type, length, nullCount, nullBitmap };
  const values = column.values;
  switch (column.kind) {
    case 'integer':
      return makeData({
        ...base,
        type: new Int32(),
        data: Int32Array.from(values, (v) => Number(v ?? 0)),
      });
    case 'number':
      return makeData({
        ...base,
        type: new Float64(),
        data: Float64Array.from(values, (v) => Number(v ?? 0)),
      });
    case 'boolean': {
      const bits = new Uint8Array(Math.ceil(length / 8));
      values.forEach((v, i) => {
        if (v === true) bits[i >> 3] = (bits[i >> 3] ?? 0) | (1 << (i & 7));
      });
      return makeData({ ...base, type: new Bool(), data: bits });
    }
    case 'date':
      return makeData({
        ...base,
        type: new DateDay(),
        data: Int32Array.from(values, (v) =>
          v instanceof Date ? Math.floor(v.getTime() / DAY_MS) : 0,
        ),
      });
    case 'timestamp':
      return makeData({
        ...base,
        type: new TimestampMillisecond(),
        data: BigInt64Array.from(values, (v) => BigInt(v instanceof Date ? v.getTime() : 0)),
      });
    case 'text': {
      const encoder = new TextEncoder();
      const parts = values.map((v) => encoder.encode(v === null ? '' : String(v)));
      const valueOffsets = new Int32Array(length + 1);
      parts.forEach((p, i) => (valueOffsets[i + 1] = (valueOffsets[i] ?? 0) + p.length));
      const data = new Uint8Array(valueOffsets[length] ?? 0);
      parts.forEach((p, i) => data.set(p, valueOffsets[i] ?? 0));
      return makeData({ ...base, type: new Utf8(), valueOffsets, data });
    }
  }
}

/** An Arrow table with the columns in order (an object of columns would sort names like `2024`). */
export function arrowTable(columns: readonly SheetColumn[]): Table {
  const children = columns.map(columnData);
  const fields = columns.map(
    (c, i) => new Field(c.name, children[i]?.type ?? arrowType(c.kind), true),
  );
  const schema = new Schema(fields);
  const length = columns[0]?.values.length ?? 0;
  const data = makeData({ type: new Struct(fields), length, nullCount: 0, children });
  return new Table(schema, [new RecordBatch(schema, data)]);
}
