// Converts data between JSON, YAML and TOML. Values pass through plain JavaScript values; dates
// are TomlDate objects, which remember whether they are a date, a date and time, a time of day,
// and whether they have an offset. Notes say what could not carry over.
import { parse as parseToml, stringify as stringifyToml, TomlDate, TomlError } from 'smol-toml';
import {
  parseAllDocuments,
  stringify as stringifyYaml,
  visit,
  type ScalarTag,
  type Tags,
} from 'yaml';

export type DataFormat = 'json' | 'yaml' | 'toml';
export type FromFormat = 'auto' | DataFormat;

export const FORMAT_LABELS: Record<DataFormat, string> = {
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
};

/** A conversion that failed, with a message for the reader. */
export class ConvertError extends Error {}

const FRACTION = /(\d{2}:\d{2}:\d{2})\.(\d+)/;

/**
 * A TomlDate that writes its seconds as they were given: `07:32:00`, not `07:32:00.000`, and
 * `00:32:00.999999`, not `00:32:00.999` (JavaScript dates hold milliseconds only).
 */
export class DataDate extends TomlDate {
  #fraction: string;
  constructor(text: string, fraction?: string) {
    super(text);
    this.#fraction = fraction ?? FRACTION.exec(text)?.[2] ?? '';
  }

  override toISOString(): string {
    const iso = super.toISOString();
    const digits = this.#fraction.replace(/0+$/, '');
    return iso.replace(/(\d{2}:\d{2}:\d{2})\.\d{3}/, (_all, hms: string) =>
      digits ? `${hms}.${digits}` : hms,
    );
  }
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Why a date or time written as `YYYY-MM-DD`, `HH:MM:SS` or both is not real, or null. */
export function impossibleDate(text: string): string | null {
  const d = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (d) {
    const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
    if (m < 1 || m > 12 || day < 1 || day > daysIn(y, m)) return `${d[0]} is not a date`;
  }
  const t = /(?:^|[Tt ])(\d{1,2}):(\d{2}):(\d{2})/.exec(text);
  if (t && (Number(t[1]) > 23 || Number(t[2]) > 59 || Number(t[3]) > 60))
    return `${t[0].trim()} is not a time`;
  return null;
}

/** YAML 1.1 timestamps: a date, or a date and time with an optional offset. */
const TIMESTAMP =
  /^(\d{4}-\d{2}-\d{2})(?:(?:[Tt]|[ \t]+)(\d{1,2}:\d{2}:\d{2}(?:\.\d+)?)(?:[ \t]*(Z|[-+]\d{1,2}(?::?\d{2})?))?)?$/;

/** A TomlDate for a YAML timestamp, or the text when it is not a real date. */
function yamlDate(text: string): TomlDate | string {
  const m = TIMESTAMP.exec(text);
  if (!m) return text;
  const [, date, time, zone] = m;
  let iso = date ?? '';
  if (time) {
    iso += `T${time.length === 7 ? `0${time}` : time}`;
    if (zone) {
      const z = /^([-+])(\d{1,2}):?(\d{2})?$/.exec(zone);
      iso += z ? `${z[1]}${(z[2] ?? '').padStart(2, '0')}:${z[3] ?? '00'}` : 'Z';
    }
  }
  if (impossibleDate(iso)) return text;
  const d = new DataDate(iso);
  return d.isValid() ? d : text;
}

const dateTag: ScalarTag = {
  identify: (value) => value instanceof Date,
  default: true,
  tag: 'tag:yaml.org,2002:timestamp',
  test: TIMESTAMP,
  resolve: (text) => yamlDate(text),
  stringify: (item) => (item.value as Date).toISOString(),
};

const YAML_OPTIONS: {
  customTags: Tags;
  uniqueKeys: boolean;
  merge: boolean;
  intAsBigInt: boolean;
} = {
  customTags: [dateTag],
  uniqueKeys: true,
  merge: true,
  intAsBigInt: true,
};

/**
 * Dates and times in TOML text, outside strings and comments, with their line. smol-toml rolls
 * 2024-02-30 over to March and keeps milliseconds only, so the page checks the text itself.
 */
export function tomlDateLiterals(text: string): { literal: string; line: number }[] {
  const out: { literal: string; line: number }[] = [];
  const literal =
    /\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[-+]\d{2}:\d{2})?)?|\d{2}:\d{2}:\d{2}(?:\.\d+)?/y;
  let line = 1;
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    if (c === '\n') {
      line += 1;
      i += 1;
    } else if (c === '#') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (c === '"' || c === "'") {
      const triple = text.startsWith(c.repeat(3), i);
      const close = triple ? c.repeat(3) : c;
      let j = i + close.length;
      while (j < text.length && !text.startsWith(close, j)) {
        if (c === '"' && text[j] === '\\') j += 1;
        else if (!triple && text[j] === '\n') break;
        j += 1;
      }
      // Quotes that close a multi-line string may be followed by up to two more of them.
      const end = Math.min(text.length, j + close.length);
      for (let k = i; k < end; k++) if (text[k] === '\n') line += 1;
      i = end;
    } else if (/\d/.test(c) && !/[\w.]/.test(text[i - 1] ?? '')) {
      literal.lastIndex = i;
      const m = literal.exec(text);
      if (m) {
        out.push({ literal: m[0], line });
        i += m[0].length;
      } else i += 1;
    } else i += 1;
  }
  return out;
}

/** Values that need a word in the notes: YAML tags with no meaning here, binary data. */
interface YamlFacts {
  tags: Set<string>;
  binary: boolean;
}

type Reviver = (
  this: unknown,
  key: string,
  value: unknown,
  context?: { source?: string },
) => unknown;

/** Integers too large for a JavaScript number stay exact, as BigInt. */
const keepBigIntegers: Reviver = (_key, value, context) =>
  typeof value === 'number' &&
  !Number.isSafeInteger(value) &&
  context?.source !== undefined &&
  /^-?\d+$/.test(context.source)
    ? BigInt(context.source)
    : value;

function parseJson(text: string): unknown {
  return JSON.parse(text, keepBigIntegers as (key: string, value: unknown) => unknown);
}

/** The format of a text: JSON if it parses as JSON, else TOML if it parses as TOML, else YAML. */
export function detectFormat(text: string): DataFormat {
  try {
    parseJson(text);
    return 'json';
  } catch {
    // not JSON
  }
  if (!text.trim()) return 'json';
  try {
    parseToml(text);
    return 'toml';
  } catch {
    return 'yaml';
  }
}

function lineCol(text: string, index: number): string {
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  const col = index - before.lastIndexOf('\n');
  return `line ${line}, column ${col}`;
}

export interface Parsed {
  value: unknown;
  format: DataFormat;
  notes: string[];
}

/** Reads a text in the given format. Throws a ConvertError with a readable message. */
export function parseData(text: string, from: FromFormat): Parsed {
  const format = from === 'auto' ? detectFormat(text) : from;
  const notes: string[] = [];
  if (!text.trim()) throw new ConvertError('The input is empty.');
  if (format === 'json') {
    try {
      return { value: parseJson(text), format, notes };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const at = /position (\d+)/.exec(message);
      const where = at ? ` (${lineCol(text, Number(at[1]))})` : '';
      // V8 adds the position, or the start of the text, to its messages.
      const reason = message
        .replace(/ in JSON at position \d+.*$/, '')
        .replace(/, ".*" is not valid JSON$/s, '');
      throw new ConvertError(`Not valid JSON${where}: ${reason}`);
    }
  }
  if (format === 'toml') {
    try {
      const literals = tomlDateLiterals(text);
      for (const { literal, line } of literals) {
        const problem = impossibleDate(literal);
        if (problem) throw new ConvertError(`Not valid TOML (line ${line}): ${problem}.`);
      }
      // Digits past the milliseconds, by the date as smol-toml reads it.
      const fractions = new Map<string, string>();
      for (const { literal } of literals) {
        const digits = FRACTION.exec(literal)?.[2];
        if (digits && digits.length > 3) {
          const key = new TomlDate(literal.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T')).toISOString();
          fractions.set(key, digits);
        }
      }
      const value = parseToml(text, { integersAsBigInt: 'asNeeded' });
      return {
        value: mapLeaves(value, (v) => {
          if (!(v instanceof TomlDate)) return v;
          const iso = v.toISOString();
          return new DataDate(iso, fractions.get(iso));
        }),
        format,
        notes,
      };
    } catch (error) {
      if (error instanceof TomlError)
        throw new ConvertError(
          `Not valid TOML (line ${error.line}, column ${error.column}): ${error.message.split('\n')[0]}`,
        );
      throw error;
    }
  }
  const docs = parseAllDocuments(text, YAML_OPTIONS);
  const list = Array.isArray(docs) ? docs : [];
  for (const doc of list) {
    const error = doc.errors[0];
    if (error) {
      const pos = error.linePos?.[0];
      const where = pos ? ` (line ${pos.line}, column ${pos.col})` : '';
      throw new ConvertError(`Not valid YAML${where}: ${error.message.split('\n')[0]}`);
    }
  }
  let comments = false;
  let anchors = false;
  for (const doc of list) {
    if (doc.commentBefore || doc.comment) comments = true;
    visit(doc, (_key, node) => {
      const n = node as { comment?: string | null; commentBefore?: string | null; anchor?: string };
      if (n.comment || n.commentBefore) comments = true;
      if (n.anchor) anchors = true;
    });
  }
  const facts: YamlFacts = { tags: new Set(), binary: false };
  for (const doc of list)
    for (const warning of doc.warnings) {
      const tag = /^Unresolved tag: (\S+)/.exec(warning.message)?.[1];
      if (warning.code === 'TAG_RESOLVE_FAILED' && tag)
        facts.tags.add(tag.replace(/^tag:yaml\.org,2002:/, '!!'));
    }
  if (comments) notes.push('YAML comments are not kept.');
  if (anchors) notes.push('YAML anchors and aliases are written out in full.');
  if (facts.tags.size)
    notes.push(
      `These YAML tags mean nothing here and were dropped, keeping the plain values: ${listNames([...facts.tags])}.`,
    );
  const values = list.map((doc) =>
    mapLeaves(doc.toJS({ maxAliasCount: 1000 }) as unknown, (v) => {
      // Integers are read as BigInt so that large ones stay exact; the others become numbers.
      if (typeof v === 'bigint' && v >= -9007199254740991n && v <= 9007199254740991n)
        return Number(v);
      if (v instanceof Uint8Array) {
        facts.binary = true;
        let text = '';
        for (const b of v) text += String.fromCharCode(b);
        return btoa(text);
      }
      return v;
    }),
  );
  if (facts.binary) notes.push('YAML binary values were written as base64 text.');
  if (values.length > 1) {
    notes.push(`The input holds ${values.length} YAML documents, read as a list.`);
    return { value: values, format, notes };
  }
  return { value: values[0] ?? null, format, notes };
}

/** A path for notes: `servers.alpha.ip`, `items[2]`. */
function pathText(path: readonly (string | number)[]): string {
  let out = '';
  for (const p of path) {
    if (typeof p === 'number') out += `[${p}]`;
    else out += (out ? '.' : '') + (/^[A-Za-z0-9_-]+$/.test(p) ? p : JSON.stringify(p));
  }
  return out || '(top level)';
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    !(v instanceof Date) &&
    !ArrayBuffer.isView(v)
  );
}

/** Copies a value, changing leaves with `leaf`; `undefined` from it drops an object key. */
function mapLeaves(
  value: unknown,
  leaf: (v: unknown, path: (string | number)[]) => unknown,
  path: (string | number)[] = [],
): unknown {
  if (Array.isArray(value)) return value.map((v, i) => mapLeaves(v, leaf, [...path, i]));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const mapped = mapLeaves(v, leaf, [...path, k]);
      if (mapped !== undefined) out[k] = mapped;
    }
    return out;
  }
  return leaf(value, path);
}

function listNames(paths: readonly string[]): string {
  const shown = paths.slice(0, 5).join(', ');
  return paths.length > 5 ? `${shown} and ${paths.length - 5} more` : shown;
}

type RawJson = { rawJSON?: (text: string) => unknown };

function writeJson(value: unknown, notes: string[]): string {
  let dates = false;
  let nonFinite = false;
  const raw = (JSON as unknown as RawJson).rawJSON;
  const text = JSON.stringify(
    mapLeaves(value, (v) => {
      if (v instanceof Date) {
        dates = true;
        return v.toISOString();
      }
      if (typeof v === 'number' && !Number.isFinite(v)) nonFinite = true;
      if (typeof v === 'bigint') return raw ? raw(String(v)) : String(v);
      return v;
    }),
    null,
    2,
  );
  if (dates) notes.push('JSON has no dates, so dates were written as text.');
  if (nonFinite) notes.push('JSON has no NaN or infinity, so they were written as null.');
  return `${text}\n`;
}

function writeYaml(value: unknown, notes: string[]): string {
  let times = false;
  const prepared = mapLeaves(value, (v) => {
    if (v instanceof TomlDate && v.isTime() && !v.isDate()) {
      times = true;
      return v.toISOString();
    }
    return v;
  });
  if (times) notes.push('YAML has no time of day without a date, so times were written as text.');
  return stringifyYaml(prepared, {
    ...YAML_OPTIONS,
    lineWidth: 0,
    aliasDuplicateObjects: false,
  });
}

function writeToml(value: unknown, notes: string[]): string {
  if (!isPlainObject(value)) {
    const what = Array.isArray(value) ? 'a list' : value === null ? 'null' : 'a single value';
    throw new ConvertError(
      `TOML needs a table (key = value pairs) at the top level, and this input is ${what}.`,
    );
  }
  const dropped: string[] = [];
  const prepared = mapLeaves(value, (v, path) => {
    if (typeof v === 'bigint' && (v > 9223372036854775807n || v < -9223372036854775808n))
      throw new ConvertError(
        `TOML integers hold 64 bits, and ${pathText(path)} is ${String(v)}. Write it as a string or a float.`,
      );
    if (v !== null) return v;
    const last = path[path.length - 1];
    if (typeof last === 'number')
      throw new ConvertError(
        `TOML has no null, and the list ${pathText(path.slice(0, -1))} holds one at position ${last + 1}.`,
      );
    dropped.push(pathText(path));
    return undefined;
  });
  if (dropped.length)
    notes.push(`TOML has no null, so these keys were left out: ${listNames(dropped)}.`);
  return stringifyToml(prepared);
}

export interface Converted {
  text: string;
  /** The format the input was read as. */
  from: DataFormat;
  notes: string[];
}

/** Writes a value in a format. Throws a ConvertError when the format cannot hold it. */
export function writeData(value: unknown, to: DataFormat, notes: string[] = []): string {
  if (to === 'json') return writeJson(value, notes);
  if (to === 'yaml') return writeYaml(value, notes);
  return writeToml(value, notes);
}

/** Reads `text` and writes it in `to`. */
export function convertData(text: string, from: FromFormat, to: DataFormat): Converted {
  const parsed = parseData(text, from);
  const notes = [...parsed.notes];
  const out = writeData(parsed.value, to, notes);
  return { text: out, from: parsed.format, notes };
}
