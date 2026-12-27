import type { TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadBytes } from '../../shared/download';
import { Button, FileDrop, TextAreaField, type ToastState } from '../../ui';
import type { Engine, QueryResult } from './engine';
import { queryErrorText } from './errors';
import { fileKind, QUERY_ACCEPT, type FileKind } from './files';
import { SHOWN_ROWS } from './limits';
import { cleanName, nameProblem, tableName } from './names';
import { ResultTable } from './ResultTable';
import {
  DEFAULT_CSV,
  EXPORT_FORMATS,
  firstTable,
  starterQuery,
  type CsvOptions,
  type ExportFormat,
  type Reader,
} from './sql';
import { TableList, type TableEntry } from './TableList';

/** The busy line shows once a job has run this long. */
const BUSY_AFTER_MS = 300;

interface Busy {
  label: string;
  started: number;
  cancellable: boolean;
}

interface Source {
  file: string;
  csv?: CsvOptions;
}

const nf = (n: number) => n.toLocaleString('en-US');
const mb = (bytes: number) => (bytes / 1e6).toFixed(1);

function seconds(ms: number): string {
  return ms < 10
    ? `${ms.toFixed(1)} ms`
    : ms < 1000
      ? `${Math.round(ms)} ms`
      : `${(ms / 1000).toFixed(2)} s`;
}

/** The line above the result table. */
function resultLine(r: QueryResult): string {
  const time = seconds(r.ms);
  if (r.total === null)
    return `More than ${nf(SHOWN_ROWS)} rows (not counted) · ${time} · showing the first ${nf(r.rows.length)}`;
  if (r.total === 0) return `No rows · ${time}`;
  const rows = `${nf(r.total)} ${r.total === 1 ? 'row' : 'rows'} · ${time}`;
  return r.total > r.rows.length ? `${rows} · showing the first ${nf(r.rows.length)}` : rows;
}

function readerFor(kind: Exclude<FileKind, 'xlsx'>): Reader {
  return kind === 'csv' ? { kind, options: { ...DEFAULT_CSV } } : { kind };
}

export interface QueryTabProps {
  sql: string;
  onSql: (sql: string) => void;
  toast: ToastState;
}

export function QueryTab({ sql, onSql, toast }: QueryTabProps) {
  const engineRef = useRef<Engine | null>(null);
  const starting = useRef<Promise<Engine> | null>(null);
  const sqlRef = useRef(sql);
  sqlRef.current = sql;
  const autoSql = useRef<string | null>(null);
  const cache = useRef(new Map<string, TableEntry>());
  const sources = useRef(new Map<string, Source>());
  const nextId = useRef(1);
  const workingRef = useRef(false);

  const [tables, setTables] = useState<TableEntry[]>([]);
  const tablesRef = useRef(tables);
  tablesRef.current = tables;
  const [notes, setNotes] = useState<string[]>([]);
  const [working, setWorkingState] = useState(false);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [now, setNow] = useState(0);
  const [loading, setLoading] = useState<{ loaded: number; total: number } | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  /** Counts finished jobs, so that tests can tell one result from the next. */
  const [done, setDone] = useState(0);

  const setWorking = (value: boolean) => {
    workingRef.current = value;
    setWorkingState(value);
  };

  useEffect(() => {
    if (!busy) return;
    setNow(performance.now());
    const timer = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(timer);
  }, [busy]);

  const getEngine = async (): Promise<Engine> => {
    if (engineRef.current) return engineRef.current;
    starting.current ??= (async () => {
      setLoading({ loaded: 0, total: 0 });
      try {
        const { Engine } = await import('./engine');
        const engine = new Engine();
        await engine.start((loaded, total) => setLoading({ loaded, total }));
        engineRef.current = engine;
        return engine;
      } finally {
        setLoading(null);
      }
    })();
    try {
      return await starting.current;
    } catch (e) {
      starting.current = null;
      throw e;
    }
  };

  /** Reads the table list again. Tables in `changed` have their row count taken again. */
  const refresh = async (engine: Engine, changed: ReadonlySet<string> = new Set()) => {
    const list = await engine.tables().catch(() => []);
    const next: TableEntry[] = [];
    for (const t of list) {
      const cached = cache.current.get(t.name);
      const entry: TableEntry = {
        id: cached?.id ?? nextId.current++,
        name: t.name,
        kind: t.kind,
        columns: cached?.columns ?? [],
        rows: cached?.rows ?? null,
        file: sources.current.get(t.name)?.file,
        csv: sources.current.get(t.name)?.csv,
        error: cached?.error,
      };
      try {
        entry.columns = await engine.columns(t.name);
        if (!cached || t.kind === 'table' || changed.has(t.name))
          entry.rows = await engine.rowCount(t.name);
      } catch {
        entry.rows = null;
      }
      next.push(entry);
    }
    next.sort((a, b) => a.id - b.id);
    cache.current = new Map(next.map((t) => [t.name, t]));
    setTables(next);
  };

  /** Runs a job with the busy line, and handles DuckDB being cancelled or started again. */
  const job = async <T,>(
    label: string,
    work: (engine: Engine) => Promise<T>,
    { keepResult = false } = {},
  ) => {
    if (workingRef.current) return undefined;
    setWorking(true);
    setError(null);
    setStatus(null);
    let engine: Engine;
    try {
      engine = await getEngine();
    } catch (e) {
      setError(`DuckDB could not start: ${queryErrorText(e)}`);
      setWorking(false);
      return undefined;
    }
    setBusy({ label, started: performance.now(), cancellable: true });
    try {
      return await work(engine);
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (name === 'Cancelled') setStatus('Cancelled.');
      else if (name === 'Restarted')
        setError(
          `DuckDB stopped (${e instanceof Error ? e.message : String(e)}) and was started again. The opened files are back; tables made by queries are gone.`,
        );
      else setError(queryErrorText(e, sqlRef.current));
      // A result that no longer matches the SQL would be misleading.
      if (!keepResult) setResult(null);
      return undefined;
    } finally {
      setBusy(null);
      await refresh(engine);
      setWorking(false);
      setDone((n) => n + 1);
    }
  };

  const run = async (script = sqlRef.current) => {
    if (!script.trim()) {
      setError('Type a query first.');
      return;
    }
    const r = await job('Running', (engine) => engine.run(script));
    if (r) setResult(r);
  };

  const cancel = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const restarted = await engine.cancel();
    if (restarted)
      toast.show('DuckDB was started again to stop the query. Tables made by queries are gone.');
  };

  /** Set while files dropped together are handled, so their messages are listed together. */
  const dropping = useRef(false);

  /** Files that do not match the accepted types: each gets a message, even while busy. */
  const onReject = (files: File[]) => {
    const refused = files.map((file) => {
      const kind = fileKind(file);
      return typeof kind === 'string'
        ? `${file.name}: not a CSV, TSV, JSON, NDJSON, Parquet or Excel (.xlsx) file.`
        : kind.refused;
    });
    setNotes((notes) => (dropping.current ? [...notes, ...refused] : refused));
  };

  const onFiles = async (files: File[]) => {
    dropping.current = true;
    queueMicrotask(() => (dropping.current = false));
    if (workingRef.current) {
      setNotes(['Wait for the query to finish, then open the files again.']);
      return;
    }
    const messages: string[] = [];
    const accepted: { file: File; kind: FileKind }[] = [];
    for (const file of files) {
      const kind = fileKind(file);
      if (typeof kind === 'string') accepted.push({ file, kind });
      else messages.push(kind.refused);
    }
    setNotes(messages);
    if (accepted.length === 0) return;
    /** Messages for this drop, added to those of files refused alongside it. */
    const reported = messages.length;
    setWorking(true);
    setError(null);
    let engine: Engine;
    try {
      engine = await getEngine();
    } catch (e) {
      setNotes((notes) => [...notes, `DuckDB could not start: ${queryErrorText(e)}`]);
      setWorking(false);
      return;
    }
    const added: string[] = [];
    const taken = () => [...tablesRef.current.map((t) => t.name), ...added];
    for (const { file, kind } of accepted) {
      try {
        if (kind === 'xlsx') {
          const { readWorkbook } = await import('./workbook');
          const sheets = await readWorkbook(file);
          const filled = sheets.filter((s) => s.table);
          if (filled.length === 0) messages.push(`${file.name}: the workbook has no data.`);
          for (const s of sheets) {
            if (!s.table) {
              if (filled.length) messages.push(`${file.name}: sheet “${s.sheet}” is empty.`);
              continue;
            }
            const name = tableName(file.name, taken(), filled.length > 1 ? s.sheet : undefined);
            await engine.addArrow(name, s.table);
            sources.current.set(name, { file: file.name });
            added.push(name);
          }
        } else {
          const reader = readerFor(kind);
          const name = tableName(file.name, taken());
          await engine.addFile(file, name, reader);
          sources.current.set(name, {
            file: file.name,
            csv: reader.kind === 'csv' ? reader.options : undefined,
          });
          added.push(name);
        }
      } catch (e) {
        messages.push(`${file.name}: ${queryErrorText(e)}`);
      }
    }
    const later = messages.slice(reported);
    if (later.length) setNotes((notes) => [...notes, ...later]);
    // New tables are listed in the order the files were opened.
    for (const name of added)
      if (!cache.current.has(name))
        cache.current.set(name, {
          id: nextId.current++,
          name,
          kind: 'view',
          columns: [],
          rows: null,
        });
    await refresh(engine, new Set(added));
    setWorking(false);
    const first = added[0];
    if (first && (!sqlRef.current.trim() || sqlRef.current === autoSql.current)) {
      const query = starterQuery(first);
      autoSql.current = query;
      onSql(query);
      await run(query);
    }
  };

  const check = (current: string, name: string) =>
    nameProblem(
      name,
      current,
      tablesRef.current.map((t) => t.name),
    );

  const rename = async (from: string, to: string): Promise<string | null> => {
    const engine = engineRef.current;
    const entry = cache.current.get(from);
    if (!engine || !entry || workingRef.current) return 'Wait for the query to finish.';
    try {
      await engine.rename(from, to, entry.kind);
    } catch (e) {
      return queryErrorText(e);
    }
    const source = sources.current.get(from);
    if (source) {
      sources.current.delete(from);
      sources.current.set(to, source);
    }
    cache.current.delete(from);
    cache.current.set(to, { ...entry, name: to });
    if (sqlRef.current === autoSql.current) {
      const query = starterQuery(to);
      autoSql.current = query;
      onSql(query);
    }
    await refresh(engine);
    return null;
  };

  const setCsv = async (name: string, options: CsvOptions) => {
    const engine = engineRef.current;
    const source = sources.current.get(name);
    const entry = cache.current.get(name);
    if (!engine || !source || !entry || workingRef.current) return;
    setWorking(true);
    // The fields show the new settings at once, and go back if DuckDB cannot read the file so.
    const previous = source.csv;
    setTables((list) => list.map((t) => (t.name === name ? { ...t, csv: options } : t)));
    source.csv = options;
    try {
      await engine.setReader(name, { kind: 'csv', options });
      cache.current.set(name, { ...entry, error: undefined });
    } catch (e) {
      source.csv = previous;
      cache.current.set(name, { ...entry, error: queryErrorText(e) });
    }
    await refresh(engine, new Set([name]));
    setWorking(false);
  };

  const remove = async (name: string) => {
    const engine = engineRef.current;
    const entry = cache.current.get(name);
    if (!engine || !entry || workingRef.current) return;
    setWorking(true);
    try {
      await engine.remove(name, entry.kind);
    } catch (e) {
      setError(queryErrorText(e));
    }
    sources.current.delete(name);
    cache.current.delete(name);
    await refresh(engine);
    setWorking(false);
  };

  const exportName = (statement: string) => {
    const table = firstTable(statement);
    return table ? cleanName(table) : 'query';
  };

  const download = async (format: ExportFormat) => {
    const r = result;
    if (!r) return;
    const info = EXPORT_FORMATS.find((f) => f.value === format);
    await job(
      'Exporting',
      async (engine) => {
        const bytes = await engine.exportResult(r.statement, format);
        const base = exportName(r.statement);
        downloadBytes(
          bytes as Uint8Array<ArrayBuffer>,
          `${base}-result.${format}`,
          info?.type ?? 'application/octet-stream',
        );
      },
      { keepResult: true },
    );
  };

  const copyTsv = async () => {
    const r = result;
    if (!r) return;
    await job(
      'Copying',
      async (engine) => {
        const bytes = await engine.exportResult(r.statement, 'tsv');
        const text = new TextDecoder().decode(bytes);
        toast.show((await copyText(text)) ? 'Copied as TSV' : 'Clipboard unavailable');
      },
      { keepResult: true },
    );
  };

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void run();
    }
  };

  const showBusy = busy && now - busy.started >= BUSY_AFTER_MS;

  const tableList =
    tables.length === 0 ? (
      <p class="query-empty">Each file becomes a table named after it.</p>
    ) : (
      <TableList
        tables={tables}
        check={check}
        onRename={rename}
        onCsv={(name, options) => void setCsv(name, options)}
        onRemove={(name) => void remove(name)}
        disabled={working}
      />
    );

  // Files, then the SQL and the result, then the tables: on a narrow screen the SQL comes before
  // the table settings. On a wide one the files and tables share the left column.
  return (
    <div class="query-layout">
      <section class="query-files" aria-label="Files">
        <FileDrop
          accept={QUERY_ACCEPT}
          multiple
          onFiles={(f) => void onFiles(f)}
          onReject={onReject}
          disabled={working}
        >
          or drop CSV, TSV, JSON, NDJSON, Parquet or .xlsx files here
        </FileDrop>
        {notes.length > 0 && (
          <ul class="query-notes" aria-live="polite">
            {notes.map((note, i) => (
              <li key={i} class="ui-error query-pre">
                {note}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div class="query-main">
        <TextAreaField
          label="SQL"
          id="query-sql"
          value={sql}
          onInput={onSql}
          onKeyDown={onKeyDown}
          hint="Ctrl+Enter (⌘+Enter on a Mac) runs it."
          error={error === null ? undefined : <span class="query-pre">{error}</span>}
          rows={6}
          mono
          spellcheck={false}
          autoComplete="off"
          autoCapitalize="off"
        />
        <div class="ui-actions">
          <Button variant="primary" onClick={() => void run()} disabled={working}>
            Run
          </Button>
          <p class="query-busy" aria-live="polite">
            {loading && (
              <>
                Loading DuckDB…{' '}
                {loading.total > 0 && (
                  <span aria-hidden="true">
                    {mb(loading.loaded)} of {mb(loading.total)} MB
                  </span>
                )}
              </>
            )}
          </p>
          {showBusy && (
            <p class="query-busy">
              {busy.label}…{' '}
              <span aria-hidden="true">{Math.floor((now - busy.started) / 1000)} s</span>
              {busy.cancellable && (
                <Button variant="text" onClick={() => void cancel()}>
                  Cancel
                </Button>
              )}
            </p>
          )}
        </div>
        <p class="query-status" aria-live="polite" data-done={done}>
          {status ?? (result ? resultLine(result) : '')}
        </p>
        {result && result.columns.length > 0 && (
          <>
            <ResultTable columns={result.columns} rows={result.rows} />
            <div class="ui-actions query-export" role="group" aria-label="Export the whole result">
              {EXPORT_FORMATS.map((f) => (
                <Button key={f.value} onClick={() => void download(f.value)} disabled={working}>
                  Download {f.label}
                </Button>
              ))}
              <Button onClick={() => void copyTsv()} disabled={working}>
                Copy as TSV
              </Button>
            </div>
          </>
        )}
      </div>
      <section class="query-tables-column" aria-label="Tables">
        {tableList}
      </section>
    </div>
  );
}
