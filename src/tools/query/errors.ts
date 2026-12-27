// Messages for failed queries: DuckDB's own text, with a line added where the cause is a limit
// of this page (no network, no extensions, the memory limit).
import { MEMORY_LIMIT_TEXT } from './limits';
import { WRAPPER_PREFIXES } from './sql';

const NETWORK =
  /\b(?:https?|s3|s3a|s3n|gcs|gs|r2|az|azure|abfss|hf|hdfs):\/\/|NetworkError|XMLHttpRequest|Content Security Policy|Failed to fetch|HTTP (?:GET|HEAD) error|extensions\.duckdb\.org/i;
const INSTALL = /^\s*(?:force\s+)?(?:install|load)\s/im;
const MISSING_EXTENSION =
  /exists in the \w+ extension|Extension .* (?:not found|could not be loaded)|duckdb_extension/i;

export const NO_NETWORK =
  'This tool reads only opened files and never loads data from the internet.';
export const NO_EXTENSIONS =
  'Extensions are turned off. Only the json and parquet extensions are available, loaded from this site.';

export interface DuckDBError {
  /** DuckDB's exception type, such as `Parser` or `Binder`, when the error says it. */
  type: string | null;
  /** The message as DuckDB prints it: `Parser Error: syntax error at or near "x"`. */
  text: string;
}

/**
 * The type and text of an error from DuckDB. In the browser some errors arrive as JSON
 * (`{"exception_type":"Parser","exception_message":"…"}`), others as text.
 */
export function duckdbError(error: unknown): DuckDBError {
  const raw = (error instanceof Error ? error.message : String(error))
    .trim()
    .replace(/^Error: /, '');
  if (raw.startsWith('{')) {
    try {
      const json = JSON.parse(raw) as Record<string, unknown>;
      const type = typeof json.exception_type === 'string' ? json.exception_type : null;
      const message = typeof json.exception_message === 'string' ? json.exception_message : raw;
      return { type, text: type ? `${type} Error: ${message}` : message };
    } catch {
      // not JSON after all
    }
  }
  const m = /^([A-Z][A-Za-z ]*?) Error: /.exec(raw);
  return { type: m?.[1] ?? null, text: raw };
}

/** True when DuckDB could not parse the statement. */
export function isParserError(error: unknown): boolean {
  return duckdbError(error).type === 'Parser';
}

/**
 * DuckDB's `LINE n:` excerpts without the SQL the page put around the statement (`sql`, the
 * statement as typed, tells the two apart), the caret moved to match, and each excerpt once
 * (DuckDB sometimes repeats it).
 */
export function cleanExcerpts(text: string, sql = ''): string {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(LINE \d+: )(.*)$/.exec(lines[i] ?? '');
    if (!m) continue;
    const [, label = '', rest = ''] = m;
    // A prefix the statement itself starts with, such as DESCRIBE, is the reader's own SQL.
    const prefix = WRAPPER_PREFIXES.find(
      (p) => rest.startsWith(p) && !sql.includes(rest.slice(0, p.length + 12).trimEnd()),
    );
    if (!prefix) continue;
    lines[i] = label + rest.slice(prefix.length);
    const caret = lines[i + 1];
    if (caret !== undefined && /^\s*\^\s*$/.test(caret)) {
      const at = caret.indexOf('^');
      const moved = Math.max(label.length, at - prefix.length);
      lines[i + 1] = `${' '.repeat(moved)}^`;
    }
  }
  // Drop an excerpt (a LINE line and its caret) that repeats the one before it.
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (/^LINE \d+: /.test(line)) {
      const block = `${line}\n${lines[i + 1] ?? ''}`;
      const previous = out.lastIndexOf(line);
      if (previous >= 0 && `${out[previous]}\n${out[previous + 1] ?? ''}` === block) {
        i += 1;
        while (out.length && out[out.length - 1] === '') out.pop();
        continue;
      }
    }
    out.push(line);
  }
  return out.join('\n').trimEnd();
}

/** The message to show for an error from DuckDB. `sql` is the statement that failed, if known. */
export function queryErrorText(error: unknown, sql = ''): string {
  const text = cleanExcerpts(duckdbError(error).text, sql);
  const notes: string[] = [];
  if (/Out of Memory Error/i.test(text))
    notes.push(`DuckDB is limited to ${MEMORY_LIMIT_TEXT} of memory on this page.`);
  if (INSTALL.test(sql) || MISSING_EXTENSION.test(text)) notes.push(NO_EXTENSIONS);
  else if (NETWORK.test(sql) || NETWORK.test(text)) notes.push(NO_NETWORK);
  const added = notes.filter((note) => !text.includes(note));
  return added.length ? `${text}\n\n${added.join(' ')}` : text;
}
