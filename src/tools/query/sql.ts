// SQL text for the page: splitting a script into statements, quoting, the views that read
// opened files, and the COPY statements that export a result. Nothing here runs SQL.

/** A SQL string literal: `it's` becomes `'it''s'`. */
export function quoteString(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** A quoted identifier: `my "t"` becomes `"my ""t"""`. */
export function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

// Where a block comment starting at `start` ends. DuckDB nests block comments, so a comment
// opened inside another one needs its own end marker.
function blockCommentEnd(text: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      depth += 1;
      i += 2;
    } else if (text.startsWith('*/', i)) {
      depth -= 1;
      i += 2;
      if (depth === 0) return i;
    } else i += 1;
  }
  return text.length;
}

/**
 * Splits a script into statements at semicolons outside strings, quoted names, dollar-quoted
 * strings and comments. Statements are trimmed; empty ones and those holding only comments are
 * left out.
 */
export function splitStatements(script: string): string[] {
  const out: string[] = [];
  let start = 0;
  let i = 0;
  let code = false; // the current statement has something other than comments and spaces
  const n = script.length;
  const push = (end: number) => {
    const text = script.slice(start, end).trim();
    if (code && text) out.push(text);
    code = false;
  };
  while (i < n) {
    const c = script[i];
    const next = script[i + 1];
    if (c === '-' && next === '-') {
      const end = script.indexOf('\n', i);
      i = end < 0 ? n : end + 1;
    } else if (c === '/' && next === '*') {
      i = blockCommentEnd(script, i);
    } else if (c === "'" || c === '"') {
      code = true;
      i += 1;
      // A doubled quote stands for one quote; an E'…' string also takes backslash escapes.
      const escapes =
        c === "'" && /[eE]/.test(script[i - 2] ?? '') && !/\w/.test(script[i - 3] ?? '');
      while (i < n) {
        if (escapes && script[i] === '\\') i += 2;
        else if (script[i] === c && script[i + 1] === c) i += 2;
        else if (script[i] === c) break;
        else i += 1;
      }
      i += 1;
    } else if (c === '$') {
      code = true;
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(script.slice(i));
      // $1 is a parameter, not a dollar quote.
      if (tag && !/\w/.test(script[i - 1] ?? '')) {
        const end = script.indexOf(tag[0], i + tag[0].length);
        i = end < 0 ? n : end + tag[0].length;
      } else i += 1;
    } else if (c === ';') {
      push(i);
      i += 1;
      start = i;
    } else {
      if (c && !/\s/.test(c)) code = true;
      i += 1;
    }
  }
  push(n);
  return out;
}

/** A statement without the comments and spaces before it. */
function withoutLeadingComments(sql: string): string {
  let s = sql;
  for (;;) {
    const t = s.replace(/^\s+/, '');
    if (t.startsWith('--')) s = t.slice(t.indexOf('\n') < 0 ? t.length : t.indexOf('\n') + 1);
    else if (t.startsWith('/*')) s = t.slice(blockCommentEnd(t, 0));
    else return t;
  }
}

/**
 * True for INSTALL, FORCE INSTALL, LOAD and UPDATE EXTENSIONS, also as a prepared statement,
 * which the page refuses: extensions are off.
 */
export function isExtensionStatement(statement: string): boolean {
  return /^(?:prepare\s+\S+\s+as\s+)?(?:force\s+)?(?:install|load|update\s+extensions)\b/i.test(
    withoutLeadingComments(statement),
  );
}

/** Drops trailing semicolons, spaces and comments that end a statement. */
export function trimStatement(sql: string): string {
  return splitStatements(sql)[0] ?? '';
}

export type Delimiter = 'auto' | 'comma' | 'semicolon' | 'tab' | 'pipe';
export type HeaderChoice = 'auto' | 'yes' | 'no';

/** Overrides for DuckDB's CSV detection. */
export interface CsvOptions {
  delimiter: Delimiter;
  header: HeaderChoice;
  /** Read every column as text instead of detecting types. */
  allText: boolean;
}

export const DEFAULT_CSV: CsvOptions = { delimiter: 'auto', header: 'auto', allText: false };

const DELIMITERS: Record<Exclude<Delimiter, 'auto'>, string> = {
  comma: ',',
  semicolon: ';',
  tab: '\t',
  pipe: '|',
};

/** How an opened file is read. Excel sheets are inserted as tables and have no reader. */
export type Reader =
  | { kind: 'csv'; options: CsvOptions }
  | { kind: 'json' }
  | { kind: 'ndjson' }
  | { kind: 'parquet' };

/** The table function call that reads a registered file. */
export function readCall(file: string, reader: Reader): string {
  const path = quoteString(file);
  switch (reader.kind) {
    case 'csv': {
      const o = reader.options;
      const args = [path];
      if (o.delimiter !== 'auto') args.push(`delim = ${quoteString(DELIMITERS[o.delimiter])}`);
      if (o.header !== 'auto') args.push(`header = ${o.header === 'yes'}`);
      if (o.allText) args.push('all_varchar = true');
      return `read_csv(${args.join(', ')})`;
    }
    case 'json':
      return `read_json(${path})`;
    case 'ndjson':
      return `read_json(${path}, format = 'newline_delimited')`;
    case 'parquet':
      return `read_parquet(${path})`;
  }
}

/** The view that makes an opened file a table. */
export function createView(name: string, file: string, reader: Reader): string {
  return `CREATE OR REPLACE VIEW ${quoteIdent(name)} AS SELECT * FROM ${readCall(file, reader)}`;
}

export type ExportFormat = 'csv' | 'tsv' | 'json' | 'ndjson' | 'parquet';

export const EXPORT_FORMATS: readonly { value: ExportFormat; label: string; type: string }[] = [
  { value: 'csv', label: 'CSV', type: 'text/csv' },
  { value: 'json', label: 'JSON', type: 'application/json' },
  { value: 'ndjson', label: 'NDJSON', type: 'application/x-ndjson' },
  { value: 'parquet', label: 'Parquet', type: 'application/vnd.apache.parquet' },
];

const COPY_OPTIONS: Record<ExportFormat, string> = {
  csv: "FORMAT csv, HEADER true, DELIMITER ','",
  tsv: "FORMAT csv, HEADER true, DELIMITER '\t'",
  json: 'FORMAT json, ARRAY true',
  ndjson: 'FORMAT json',
  parquet: 'FORMAT parquet',
};

/**
 * COPY statements that write the result of `statement` to `file`, to try in turn: the statement
 * as it is, then wrapped in a SELECT, which DESCRIBE, SHOW and SUMMARIZE need.
 */
export function copyStatements(statement: string, file: string, format: ExportFormat): string[] {
  const s = trimStatement(statement);
  const options = `(${COPY_OPTIONS[format]})`;
  const to = `TO ${quoteString(file)} ${options}`;
  // The line break keeps a comment at the end of the statement from hiding the parenthesis.
  return [`COPY (${s}\n) ${to}`, `COPY (SELECT * FROM (${s}\n)) ${to}`];
}

/**
 * DESCRIBE for a statement's result: the statement itself, or wrapped as a subquery, which
 * SHOW and SUMMARIZE need. The plain form keeps repeated column names (a subquery renames them).
 */
export function describeStatement(statement: string, wrap = true): string {
  const s = trimStatement(statement);
  return wrap ? `DESCRIBE SELECT * FROM (${s}\n)` : `DESCRIBE ${s}\n`;
}

/** The SQL the page puts around a statement, which error messages should not show. */
export const WRAPPER_PREFIXES = [
  'DESCRIBE SELECT * FROM (',
  'SELECT COLUMNS(*)::VARCHAR FROM (',
  'SELECT count(*) AS n FROM (',
  'COPY (SELECT * FROM (',
  'COPY (',
  'DESCRIBE ',
] as const;

/**
 * A statement's result with every value as DuckDB's own text, for the result table: DuckDB
 * prints types such as HUGEINT, BIT, ENUM, TIMESTAMP_NS and TIMETZ exactly.
 */
export function displayStatement(statement: string): string {
  return `SELECT COLUMNS(*)::VARCHAR FROM (${trimStatement(statement)}\n)`;
}

/** Counts the rows of a statement's result, when it can be used as a subquery. */
export function countStatement(statement: string): string {
  return `SELECT count(*) AS n FROM (${trimStatement(statement)}\n)`;
}

/** The query a newly opened table fills in. */
export function starterQuery(table: string): string {
  return `SELECT * FROM ${/^[a-z_][a-z0-9_]*$/.test(table) ? table : quoteIdent(table)} LIMIT 100`;
}

/**
 * The first table a statement reads from (`FROM people`, `FROM "my table"`), for naming exported
 * files; null when there is none, as in `SELECT 42` or `FROM read_csv(…)`.
 */
export function firstTable(statement: string): string | null {
  const text = statement
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  const m =
    /\b(?:from|join)\s+(?:"((?:[^"]|"")+)"|([A-Za-z_][A-Za-z0-9_$]*)(?![A-Za-z0-9_$]|\s*\())/i.exec(
      text,
    );
  if (!m) return null;
  return m[1] !== undefined ? m[1].replaceAll('""', '"') : (m[2] ?? null);
}
