// Messages for failed queries: DuckDB's own text, with a line added where the cause is a limit
// of this page (no network, no extensions, the memory limit).
import { MEMORY_LIMIT_TEXT } from './limits';

const NETWORK =
  /\b(?:https?|s3|s3a|s3n|gcs|gs|r2|az|azure|abfss|hf|hdfs):\/\/|httpfs|NetworkError|XMLHttpRequest|Content Security Policy|Failed to fetch|HTTP (?:GET|HEAD) error|extensions\.duckdb\.org/i;
const INSTALL = /^\s*(?:force\s+)?(?:install|load)\s/im;
const MISSING_EXTENSION =
  /exists in the \w+ extension|Extension .* (?:not found|could not be loaded)|duckdb_extension/i;

export const NO_NETWORK =
  'This tool reads only opened files and never loads data from the internet.';
export const NO_EXTENSIONS =
  'Extensions are turned off. Only the json and parquet extensions are available, loaded from this site.';

/** The message to show for an error from DuckDB. `sql` is the statement that failed, if known. */
export function queryErrorText(error: unknown, sql = ''): string {
  let text = (error instanceof Error ? error.message : String(error)).trim();
  text = text.replace(/^Error: /, '');
  const notes: string[] = [];
  if (/Out of Memory Error/i.test(text))
    notes.push(`DuckDB is limited to ${MEMORY_LIMIT_TEXT} of memory on this page.`);
  if (INSTALL.test(sql) || MISSING_EXTENSION.test(text)) notes.push(NO_EXTENSIONS);
  else if (NETWORK.test(sql) || NETWORK.test(text)) notes.push(NO_NETWORK);
  const added = notes.filter((note) => !text.includes(note));
  return added.length ? `${text}\n\n${added.join(' ')}` : text;
}
