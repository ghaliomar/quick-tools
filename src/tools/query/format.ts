// Text for the values in a query result, as DuckDB prints them, and DuckDB names for the Arrow
// types the result arrives in.
import {
  DataType,
  IntervalUnit,
  TimeUnit,
  type Field,
  type RecordBatch,
  type Vector,
} from 'apache-arrow';

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** `YYYY-MM-DD` for milliseconds since 1970 (UTC). */
export function dateText(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  // Year 0 is 1 BC, as DuckDB prints it.
  const day = `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return y > 0 ? `${pad(y, 4)}-${day}` : `${pad(1 - y, 4)}-${day} (BC)`;
}

/** Fractional seconds from microseconds, without trailing zeros: `.5`, `.123456`, or ''. */
function fraction(micros: number): string {
  if (!micros) return '';
  return `.${pad(micros, 6).replace(/0+$/, '')}`;
}

/** `YYYY-MM-DD HH:MM:SS[.ffffff]` for milliseconds since 1970 (UTC), fractions included. */
export function timestampText(ms: number): string {
  const whole = Math.floor(ms);
  const micros = Math.round((ms - whole) * 1000) + (((whole % 1000) + 1000) % 1000) * 1000;
  const d = new Date(whole);
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return `${dateText(whole)} ${time}${fraction(micros)}`;
}

/** `HH:MM:SS[.ffffff]` for a time of day in the given unit. */
export function timeText(value: number | bigint, unit: TimeUnit): string {
  const perSecond = {
    [TimeUnit.SECOND]: 1,
    [TimeUnit.MILLISECOND]: 1e3,
    [TimeUnit.MICROSECOND]: 1e6,
    [TimeUnit.NANOSECOND]: 1e9,
  }[unit];
  const big = BigInt(value);
  const micros = Number((big * 1_000_000n) / BigInt(perSecond));
  const seconds = Math.floor(micros / 1e6);
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}${fraction(micros % 1e6)}`;
}

/** A decimal from its unscaled integer text: `-125` with scale 2 gives `-1.25`. */
export function decimalText(unscaled: string, scale: number): string {
  if (scale <= 0) return unscaled;
  const negative = unscaled.startsWith('-');
  const digits = (negative ? unscaled.slice(1) : unscaled).padStart(scale + 1, '0');
  const text = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return negative ? `-${text}` : text;
}

/** An interval from months, days and nanoseconds, as DuckDB prints it. */
export function intervalText(months: number, days: number, nanos: bigint): string {
  const parts: string[] = [];
  const years = Math.trunc(months / 12);
  const m = months % 12;
  const plural = (n: number, unit: string) => `${n} ${unit}${Math.abs(n) === 1 ? '' : 's'}`;
  if (years) parts.push(plural(years, 'year'));
  if (m) parts.push(plural(m, 'month'));
  if (days) parts.push(plural(days, 'day'));
  if (nanos || parts.length === 0) {
    const negative = nanos < 0n;
    const micros = Number((negative ? -nanos : nanos) / 1000n);
    if (micros || parts.length === 0) {
      const t = timeText(micros, TimeUnit.MICROSECOND);
      parts.push(negative ? `-${t}` : t);
    }
  }
  return parts.join(' ');
}

/** A blob as DuckDB prints it: printable ASCII as is, other bytes as `\xAB`. */
export function blobText(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) {
    out +=
      b >= 32 && b < 127 && b !== 92
        ? String.fromCharCode(b)
        : `\\x${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** True for DuckDB type names whose values are numbers, such as `BIGINT` or `DECIMAL(10,2)`. */
export function isNumericTypeName(name: string): boolean {
  return /^(?:U?(?:TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|FLOAT|DOUBLE|DECIMAL(?:\(.*\))?|BIGNUM|VARINT)$/.test(
    name,
  );
}

/** True for column types whose values are numbers, which the table aligns right. */
export function isNumeric(type: DataType): boolean {
  return DataType.isInt(type) || DataType.isFloat(type) || DataType.isDecimal(type);
}

/** The DuckDB name of an Arrow type, such as `BIGINT` or `VARCHAR[]`. */
export function typeName(type: DataType): string {
  if (DataType.isInt(type)) {
    const names: Record<number, string> = {
      8: 'TINYINT',
      16: 'SMALLINT',
      32: 'INTEGER',
      64: 'BIGINT',
    };
    const name = names[type.bitWidth] ?? 'INTEGER';
    return type.isSigned ? name : `U${name}`;
  }
  if (DataType.isFloat(type)) return type.precision === 2 ? 'DOUBLE' : 'FLOAT';
  if (DataType.isDecimal(type)) return `DECIMAL(${type.precision},${type.scale})`;
  if (DataType.isUtf8(type) || DataType.isLargeUtf8(type)) return 'VARCHAR';
  if (DataType.isBool(type)) return 'BOOLEAN';
  if (DataType.isDate(type)) return 'DATE';
  if (DataType.isTimestamp(type)) return type.timezone ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP';
  if (DataType.isTime(type)) return 'TIME';
  if (DataType.isInterval(type) || DataType.isDuration(type)) return 'INTERVAL';
  if (DataType.isBinary(type) || DataType.isLargeBinary(type) || DataType.isFixedSizeBinary(type))
    return 'BLOB';
  if (DataType.isList(type) || DataType.isFixedSizeList(type)) {
    const child = (type.children[0] as Field | undefined)?.type;
    return `${child ? typeName(child) : 'NULL'}[]`;
  }
  if (DataType.isStruct(type))
    return `STRUCT(${type.children.map((f: Field) => `${f.name} ${typeName(f.type)}`).join(', ')})`;
  if (DataType.isMap(type)) {
    const entry = (type.children[0] as Field | undefined)?.type;
    const [k, v] = (entry?.children ?? []) as Field[];
    return `MAP(${k ? typeName(k.type) : '?'}, ${v ? typeName(v.type) : '?'})`;
  }
  if (DataType.isDictionary(type)) return typeName(type.dictionary);
  if (DataType.isNull(type)) return 'NULL';
  return String(type);
}

/** Text for one value of the given type; null for SQL NULL. */
export function valueText(value: unknown, type: DataType): string | null {
  if (value === null || value === undefined) return null;
  if (DataType.isBool(type)) return value ? 'true' : 'false';
  if (DataType.isInt(type)) return String(value);
  if (DataType.isFloat(type)) return floatText(value as number);
  if (DataType.isDecimal(type)) return decimalText(String(value), type.scale);
  if (DataType.isUtf8(type) || DataType.isLargeUtf8(type)) return String(value);
  if (DataType.isDate(type)) return dateText(Number(value));
  if (DataType.isTimestamp(type))
    return timestampText(Number(value)) + (type.timezone ? '+00' : '');
  if (DataType.isTime(type)) return timeText(value as number | bigint, type.unit);
  if (DataType.isBinary(type) || DataType.isLargeBinary(type) || DataType.isFixedSizeBinary(type))
    return blobText(value as Uint8Array);
  if (DataType.isList(type) || DataType.isFixedSizeList(type)) {
    const child = (type.children[0] as Field).type;
    const items = [...(value as Iterable<unknown>)].map((v) => valueText(v, child) ?? 'NULL');
    return `[${items.join(', ')}]`;
  }
  if (DataType.isStruct(type)) {
    const row = value as Record<string, unknown>;
    const items = type.children.map(
      (f: Field) => `'${f.name}': ${nestedText(row[f.name], f.type)}`,
    );
    return `{${items.join(', ')}}`;
  }
  if (DataType.isMap(type)) {
    const [k, v] = ((type.children[0] as Field).type.children ?? []) as Field[];
    const items = [...(value as Iterable<[unknown, unknown]>)].map(
      ([key, val]) =>
        `${k ? (valueText(key, k.type) ?? 'NULL') : String(key)}=${v ? (valueText(val, v.type) ?? 'NULL') : String(val)}`,
    );
    return `{${items.join(', ')}}`;
  }
  if (DataType.isDictionary(type)) return valueText(value, type.dictionary);
  if (DataType.isNull(type)) return null;
  if (typeof value === 'object')
    return JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v));
  return String(value);
}

/** Strings inside a struct are quoted, as DuckDB prints them. */
function nestedText(value: unknown, type: DataType): string {
  const text = valueText(value, type);
  if (text === null) return 'NULL';
  return DataType.isUtf8(type) || DataType.isLargeUtf8(type)
    ? `'${text.replaceAll("'", "\\'")}'`
    : text;
}

function floatText(n: number): string {
  if (Number.isNaN(n)) return 'nan';
  if (n === Infinity) return 'inf';
  if (n === -Infinity) return '-inf';
  return String(n);
}

/** The chunk of a column holding row `index`, and the row's position in it; null for NULL. */
function locate(
  vector: Vector,
  index: number,
): { data: Vector['data'][number]; at: number } | null {
  let i = index;
  for (const data of vector.data) {
    if (i >= data.length) {
      i -= data.length;
      continue;
    }
    const at = data.offset + i;
    if (data.nullCount > 0 && data.nullBitmap) {
      if (!((data.nullBitmap[at >> 3] ?? 0) & (1 << (at & 7)))) return null;
    }
    return { data, at };
  }
  return null;
}

/** Text for an interval, read from its buffers (Arrow JS cannot read it). */
function intervalCell(vector: Vector, index: number): string | null {
  const cell = locate(vector, index);
  if (!cell) return null;
  const values = cell.data.values as Int32Array;
  const unit = (cell.data.type as { unit: IntervalUnit }).unit;
  if (unit === IntervalUnit.MONTH_DAY_NANO) {
    const at = cell.at * 4;
    const nanos = (BigInt(values[at + 3] ?? 0) << 32n) | BigInt((values[at + 2] ?? 0) >>> 0);
    return intervalText(values[at] ?? 0, values[at + 1] ?? 0, nanos);
  }
  if (unit === IntervalUnit.DAY_TIME) {
    const at = cell.at * 2;
    return intervalText(0, values[at] ?? 0, BigInt(values[at + 1] ?? 0) * 1_000_000n);
  }
  return intervalText(values[cell.at] ?? 0, 0, 0n);
}

const UNIT_DIGITS: Record<number, number> = {
  [TimeUnit.SECOND]: 0,
  [TimeUnit.MILLISECOND]: 3,
  [TimeUnit.MICROSECOND]: 6,
  [TimeUnit.NANOSECOND]: 9,
};

/** A timestamp from its stored integer in the given unit, every digit kept. */
export function exactTimestampText(raw: bigint, unit: TimeUnit): string {
  const digits = UNIT_DIGITS[unit] ?? 0;
  const per = 10n ** BigInt(digits);
  let seconds = raw / per;
  let rest = raw % per;
  if (rest < 0n) {
    rest += per;
    seconds -= 1n;
  }
  const d = new Date(Number(seconds) * 1000);
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  const frac = digits && rest ? `.${String(rest).padStart(digits, '0').replace(/0+$/, '')}` : '';
  return `${dateText(d.getTime())} ${time}${frac}`;
}

/** Text for a timestamp, read from its buffer so that no digit is rounded away. */
function timestampCell(vector: Vector, index: number): string | null {
  const cell = locate(vector, index);
  if (!cell) return null;
  const type = cell.data.type as unknown as { unit: TimeUnit; timezone?: string | null };
  const values = cell.data.values as BigInt64Array | Int32Array;
  const raw =
    values instanceof BigInt64Array
      ? (values[cell.at] ?? 0n)
      : (BigInt(values[cell.at * 2 + 1] ?? 0) << 32n) | BigInt((values[cell.at * 2] ?? 0) >>> 0);
  return exactTimestampText(raw, type.unit) + (type.timezone ? '+00' : '');
}

/** Text for an ENUM value, looked up in the column's dictionary. */
function dictionaryCell(vector: Vector, index: number): string | null {
  const cell = locate(vector, index);
  if (!cell) return null;
  const key = Number((cell.data.values as ArrayLike<number | bigint>)[cell.at] ?? 0);
  const dictionary = cell.data.dictionary;
  if (!dictionary) return null;
  return valueText(dictionary.get(key), dictionary.type as DataType);
}

/** Text for one cell of a column. */
export function cellText(vector: Vector, index: number): string | null {
  const type = vector.type as DataType;
  if (DataType.isInterval(type)) return intervalCell(vector, index);
  if (DataType.isTimestamp(type)) return timestampCell(vector, index);
  if (DataType.isDictionary(type)) return dictionaryCell(vector, index);
  return valueText(vector.get(index), type);
}

export interface ResultColumn {
  name: string;
  type: string;
  numeric: boolean;
}

/** Column names and types of a result. */
export function resultColumns(fields: readonly Field[]): ResultColumn[] {
  return fields.map((f) => ({ name: f.name, type: typeName(f.type), numeric: isNumeric(f.type) }));
}

/** Up to `max` rows of a batch as text, NULL as null. */
export function batchRows(batch: RecordBatch, max: number): (string | null)[][] {
  const n = Math.min(batch.numRows, max);
  const columns = batch.schema.fields.map((_f, c) => batch.getChildAt(c));
  const rows: (string | null)[][] = [];
  for (let r = 0; r < n; r++) rows.push(columns.map((v) => (v ? cellText(v, r) : null)));
  return rows;
}
