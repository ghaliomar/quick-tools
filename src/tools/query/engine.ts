// DuckDB in a Web Worker: opening files as tables, running queries and exporting results. This
// module loads DuckDB-Wasm and Apache Arrow, so the page imports it only when a file is opened.
//
// Only the `eh` build ships. The worker is started from a blob: URL that imports the worker
// script, so it inherits the page's `connect-src 'self'` policy: a query that names an https://
// path, or an INSTALL of an extension, cannot reach another host.
import {
  AsyncDuckDB,
  DuckDBDataProtocol,
  VoidLogger,
  type AsyncDuckDBConnection,
} from '@duckdb/duckdb-wasm';
import workerScript from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import wasmModule from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import jsonExtension from './extensions/json.duckdb_extension.wasm?url';
import parquetExtension from './extensions/parquet.duckdb_extension.wasm?url';
import type { Table } from 'apache-arrow';
import { isParserError, NO_EXTENSIONS } from './errors';
import { batchRows, isNumericTypeName, resultColumns, type ResultColumn } from './format';
import { SETTINGS, SHOWN_ROWS } from './limits';
import {
  copyStatements,
  countStatement,
  createView,
  describeStatement,
  displayStatement,
  isExtensionStatement,
  quoteIdent,
  quoteString,
  splitStatements,
  type ExportFormat,
  type Reader,
} from './sql';

export interface QueryResult {
  columns: ResultColumn[];
  rows: (string | null)[][];
  /** Rows in the whole result; null when it is more than `rows` but could not be counted. */
  total: number | null;
  ms: number;
  /** The last statement, which Export writes out again. */
  statement: string;
  /**
   * The statement ran whole (CALL, PRAGMA, INSERT … RETURNING): Export writes the rows already
   * read instead of running it again.
   */
  whole: boolean;
}

/**
 * Start of the names of the helper tables Export fills with a whole-statement result. Each
 * export uses a name no table has and drops only that table. (DuckDB-Wasm's Arrow insert cannot
 * make a TEMP table: it writes `CREATE TABLE temp.x` without TEMP, which DuckDB refuses.)
 */
const EXPORT_TABLE = '__quick_tools_export_';

export interface Column {
  name: string;
  type: string;
}

export interface TableInfo {
  name: string;
  kind: 'view' | 'table';
  columns: Column[];
  rows: number | null;
}

/** A query stopped by Cancel. */
export class Cancelled extends Error {
  override name = 'Cancelled';
  constructor() {
    super('Cancelled');
  }
}

/** A statement the page does not run. */
export class Refused extends Error {
  override name = 'Refused';
}

/** DuckDB stopped working and was started again; opened files were registered again. */
export class Restarted extends Error {
  override name = 'Restarted';
}

interface FileSource {
  kind: 'file';
  name: string;
  /** Name of the file in DuckDB's file system. */
  path: string;
  file: File;
  reader: Reader;
}

interface ArrowSource {
  kind: 'arrow';
  name: string;
  table: Table;
}

type Source = FileSource | ArrowSource;

export type Progress = (loaded: number, total: number) => void;

function absolute(url: string): string {
  return new URL(url, document.baseURI).href;
}

/** Errors that mean the WebAssembly module itself failed, after which DuckDB is unusable. */
function isFatal(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /RuntimeError|memory access out of bounds|Aborted\(|unreachable|worker is not set|detached/i.test(
    text,
  );
}

export class Engine {
  #db: AsyncDuckDB | null = null;
  #worker: Worker | null = null;
  #user: AsyncDuckDBConnection | null = null;
  #meta: AsyncDuckDBConnection | null = null;
  #sources: Source[] = [];
  #paths = new Set<string>();
  #cancelled = false;
  #running: Promise<unknown> | null = null;
  /** Ends the running job at once, when DuckDB is started again under it. */
  #abort: (() => void) | null = null;
  /** Settles when a restart in progress has finished. */
  #restarting: Promise<void> | null = null;
  /** The rows of the last whole-statement result, for Export. */
  #whole: { result: QueryResult; table: Table } | null = null;
  #exportCount = 0;

  /** Starts DuckDB. `progress` follows the download of the WebAssembly module. */
  async start(progress?: Progress): Promise<void> {
    const blob = new Blob([`importScripts(${JSON.stringify(absolute(workerScript))});`], {
      type: 'text/javascript',
    });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    const db = new AsyncDuckDB(new VoidLogger(), worker);
    try {
      await db.instantiate(absolute(wasmModule), null, (p) =>
        progress?.(p.bytesLoaded, p.bytesTotal),
      );
    } finally {
      URL.revokeObjectURL(url);
    }
    await db.open({ query: { castBigIntToDouble: false } });
    const user = await db.connect();
    const meta = await db.connect();
    // The json and parquet readers are DuckDB extensions. Signed copies are served from this
    // site and loaded by URL before the configuration is locked.
    for (const url of [jsonExtension, parquetExtension])
      await meta.query(`LOAD ${quoteString(absolute(url))}`);
    for (const sql of SETTINGS) await meta.query(sql);
    this.#worker = worker;
    this.#db = db;
    this.#user = user;
    this.#meta = meta;
  }

  #parts() {
    if (!this.#db || !this.#user || !this.#meta) throw new Error('DuckDB has not started.');
    return { db: this.#db, user: this.#user, meta: this.#meta };
  }

  /** The database, once any restart in progress has finished. */
  async #ready() {
    await this.#restarting?.catch(() => undefined);
    return this.#parts();
  }

  /** A name for a file in DuckDB's file system, unique among the files opened. */
  #pathFor(fileName: string): string {
    let path = fileName.replace(/[\\/]/g, '_') || 'file';
    for (let i = 2; this.#paths.has(path); i++) {
      const dot = fileName.lastIndexOf('.');
      path =
        dot > 0 ? `${fileName.slice(0, dot)} (${i})${fileName.slice(dot)}` : `${fileName} (${i})`;
    }
    this.#paths.add(path);
    return path;
  }

  /** Registers a file and makes a view named `name` that reads it. Throws when DuckDB cannot read it. */
  async addFile(file: File, name: string, reader: Reader): Promise<string> {
    const { db, meta } = await this.#ready();
    const path = this.#pathFor(file.name);
    await db.registerFileHandle(path, file, DuckDBDataProtocol.BROWSER_FILEREADER, true);
    try {
      await meta.query(createView(name, path, reader));
      await meta.query(`DESCRIBE ${quoteIdent(name)}`);
    } catch (error) {
      await meta.query(`DROP VIEW IF EXISTS ${quoteIdent(name)}`).catch(() => undefined);
      await db.dropFile(path).catch(() => undefined);
      this.#paths.delete(path);
      throw error;
    }
    this.#sources.push({ kind: 'file', name, path, file, reader });
    return path;
  }

  /** Makes a table from an Arrow table (an Excel sheet). */
  async addArrow(name: string, table: Table): Promise<void> {
    await this.#ready();
    await this.#insertArrow(name, table);
  }

  async #insertArrow(name: string, table: Table): Promise<void> {
    await this.#parts().meta.insertArrowTable(table, { name, create: true });
    this.#sources.push({ kind: 'arrow', name, table });
  }

  /** Reads a file again with other CSV settings. */
  async setReader(name: string, reader: Reader): Promise<void> {
    const { meta } = await this.#ready();
    const source = this.#sources.find((s) => s.kind === 'file' && s.name === name) as
      FileSource | undefined;
    if (!source) return;
    const sql = createView(name, source.path, reader);
    await meta.query(sql);
    try {
      await meta.query(`DESCRIBE ${quoteIdent(name)}`);
    } catch (error) {
      await meta.query(createView(name, source.path, source.reader)).catch(() => undefined);
      throw error;
    }
    source.reader = reader;
  }

  async rename(from: string, to: string, kind: 'view' | 'table'): Promise<void> {
    const { meta } = await this.#ready();
    await meta.query(
      `ALTER ${kind === 'view' ? 'VIEW' : 'TABLE'} ${quoteIdent(from)} RENAME TO ${quoteIdent(to)}`,
    );
    for (const s of this.#sources) if (s.name === from) s.name = to;
  }

  async remove(name: string, kind: 'view' | 'table'): Promise<void> {
    const { db, meta } = await this.#ready();
    await meta.query(`DROP ${kind === 'view' ? 'VIEW' : 'TABLE'} IF EXISTS ${quoteIdent(name)}`);
    const source = this.#sources.find((s) => s.name === name);
    this.#sources = this.#sources.filter((s) => s !== source);
    if (source?.kind === 'file') {
      await db.dropFile(source.path).catch(() => undefined);
      this.#paths.delete(source.path);
    }
  }

  /** Tables and views in the database, with their columns. Row counts come from `rowCount`. */
  async tables(): Promise<{ name: string; kind: 'view' | 'table' }[]> {
    const { meta } = await this.#ready();
    const result = await meta.query(
      "SELECT table_name AS name, table_type AS type FROM information_schema.tables WHERE table_catalog = current_database() AND table_schema = 'main' ORDER BY table_name",
    );
    return result.toArray().map((row: { name: string; type: string }) => ({
      name: row.name,
      kind: row.type === 'VIEW' ? 'view' : 'table',
    }));
  }

  async columns(name: string): Promise<Column[]> {
    const { meta } = await this.#ready();
    const result = await meta.query(`DESCRIBE ${quoteIdent(name)}`);
    return result.toArray().map((row: { column_name: string; column_type: string }) => ({
      name: row.column_name,
      type: row.column_type,
    }));
  }

  async rowCount(name: string): Promise<number> {
    const { meta } = await this.#ready();
    const result = await meta.query(`SELECT count(*) AS n FROM ${quoteIdent(name)}`);
    return Number(result.getChildAt(0)?.get(0) ?? 0);
  }

  /** Stops the query or export in progress. True when DuckDB had to be started again. */
  async cancel(): Promise<boolean> {
    if (!this.#running) return false;
    this.#cancelled = true;
    const running = this.#running;
    // The worker answers only between steps of the query, so this is not awaited. A step that
    // DuckDB cannot interrupt (a long regular expression, reading a whole file for one batch)
    // is stopped by starting DuckDB again.
    void this.#user?.cancelSent().catch(() => false);
    const settled = await Promise.race([
      running.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
    ]);
    if (settled) return false;
    await this.restart();
    return true;
  }

  /** Starts DuckDB again and brings back the opened files. Tables made by queries are lost. */
  restart(progress?: Progress): Promise<void> {
    if (this.#restarting) return this.#restarting;
    this.#whole = null;
    const restarting = this.#restart(progress);
    this.#restarting = restarting;
    return restarting.finally(() => {
      if (this.#restarting === restarting) this.#restarting = null;
    });
  }

  async #restart(progress?: Progress): Promise<void> {
    this.#abort?.();
    this.#worker?.terminate();
    this.#db = null;
    this.#user = null;
    this.#meta = null;
    const sources = this.#sources;
    this.#sources = [];
    this.#paths.clear();
    await this.start(progress);
    for (const s of sources) {
      try {
        if (s.kind === 'file') {
          this.#paths.add(s.path);
          await this.#parts().db.registerFileHandle(
            s.path,
            s.file,
            DuckDBDataProtocol.BROWSER_FILEREADER,
            true,
          );
          await this.#parts().meta.query(createView(s.name, s.path, s.reader));
          this.#sources.push(s);
        } else await this.#insertArrow(s.name, s.table);
      } catch {
        // A file that can no longer be read is left out.
      }
    }
  }

  async #guard<T>(job: () => Promise<T>): Promise<T> {
    if (this.#running) throw new Error('Another query is running.');
    this.#cancelled = false;
    const aborted = new Promise<never>((_resolve, reject) => {
      this.#abort = () => reject(new Cancelled());
    });
    const promise = Promise.race([job(), aborted]);
    this.#running = promise;
    try {
      return await promise;
    } catch (error) {
      if (error instanceof Cancelled) throw error;
      if (this.#cancelled) throw new Cancelled();
      if (isFatal(error)) {
        await this.restart().catch(() => undefined);
        throw new Restarted(error instanceof Error ? error.message : String(error));
      }
      throw error;
    } finally {
      this.#running = null;
      this.#abort = null;
      this.#cancelled = false;
    }
  }

  #check() {
    if (this.#cancelled) throw new Cancelled();
  }

  /** Runs a script. The last statement's result is returned, its first rows as text. */
  run(script: string): Promise<QueryResult> {
    return this.#guard(async () => {
      const { user } = await this.#ready();
      const started = performance.now();
      const statements = splitStatements(script);
      if (statements.length === 0) throw new Error('Type a query first.');
      if (statements.some(isExtensionStatement)) throw new Refused(NO_EXTENSIONS);
      const last = statements[statements.length - 1] as string;
      for (const s of statements.slice(0, -1)) {
        await user.send(s);
        this.#check();
      }
      // Most statements can be read as a subquery: DuckDB then gives the types by name and
      // prints the values. Others (CALL, PRAGMA, EXPLAIN, INSERT … RETURNING) are run as they
      // are, with the values printed here from Arrow.
      let described: ResultColumn[] | null = null;
      for (const wrap of [false, true]) {
        try {
          const table = await (await user.send(describeStatement(last, wrap))).readAll();
          described = table.flatMap((b) =>
            (b.toArray() as unknown as { column_name: string; column_type: string }[]).map((r) => ({
              name: r.column_name,
              type: r.column_type,
              numeric: isNumericTypeName(r.column_type),
            })),
          );
          break;
        } catch (error) {
          this.#check();
          if (!isParserError(error)) throw error;
        }
      }
      this.#check();
      if (!described) {
        // Read whole: DuckDB-Wasm's streamed results leave out ENUM dictionaries. These statements
        // are rarely large, and Cancel still stops them by starting DuckDB again.
        const table = await user.query(last);
        this.#check();
        const rows: (string | null)[][] = [];
        for (const batch of table.batches) {
          if (rows.length >= SHOWN_ROWS) break;
          rows.push(...batchRows(batch, SHOWN_ROWS - rows.length));
        }
        const result: QueryResult = {
          columns: resultColumns(table.schema.fields),
          rows,
          total: table.numRows,
          ms: performance.now() - started,
          statement: last,
          whole: true,
        };
        this.#whole = { result, table };
        return result;
      }
      const reader = await user.send(displayStatement(last), true);
      this.#check();
      const rows: (string | null)[][] = [];
      const columns: ResultColumn[] = described;
      let seen = 0;
      let more = false;
      for await (const batch of reader) {
        this.#check();
        if (rows.length < SHOWN_ROWS) rows.push(...batchRows(batch, SHOWN_ROWS - rows.length));
        seen += batch.numRows;
        if (seen > SHOWN_ROWS) {
          more = true;
          break;
        }
      }
      let total: number | null = seen;
      if (more) {
        try {
          const counted = await user.send(countStatement(last));
          const table = await counted.readAll();
          total = Number(table[0]?.getChildAt(0)?.get(0) ?? null);
        } catch (error) {
          this.#check();
          if (isFatal(error)) throw error;
          total = null;
        }
      }
      this.#check();
      return {
        columns,
        rows,
        total,
        ms: performance.now() - started,
        statement: last,
        whole: false,
      };
    });
  }

  /**
   * Writes a result in a format, through DuckDB's COPY: the statement runs again, or, for a
   * whole-statement result, the rows already read are copied from a table made for the purpose.
   */
  exportResult(result: QueryResult, format: ExportFormat): Promise<Uint8Array> {
    return this.#guard(async () => {
      const { db, user, meta } = await this.#ready();
      const file = `export-${++this.#exportCount}.${format === 'tsv' ? 'tsv' : format}`;
      if (result.whole) {
        if (this.#whole?.result !== result)
          throw new Error('Run the statement again to export its result.');
        // A helper table with a name no table has, so no table of the reader's is touched.
        const exportName = async (): Promise<string> => {
          for (;;) {
            const candidate = `${EXPORT_TABLE}${++this.#exportCount}`;
            const taken = await meta.query(
              `SELECT count(*) AS n FROM duckdb_tables() WHERE table_name = ${quoteString(candidate)}`,
            );
            if (Number(taken.getChildAt(0)?.get(0) ?? 0) === 0) return candidate;
          }
        };
        const name = await exportName();
        const table = `main.${quoteIdent(name)}`;
        let created = false;
        try {
          await meta.insertArrowTable(this.#whole.table, { name, schema: 'main', create: true });
          created = true;
          const [copy] = copyStatements(`FROM ${table}`, file, format);
          await meta.query(copy as string);
          return await db.copyFileToBuffer(file);
        } finally {
          if (created) await meta.query(`DROP TABLE IF EXISTS ${table}`).catch(() => undefined);
          await db.dropFile(file).catch(() => undefined);
        }
      }
      const [plain, wrapped] = copyStatements(result.statement, file, format);
      try {
        try {
          await user.send(plain as string);
        } catch (error) {
          this.#check();
          // DESCRIBE, SHOW and SUMMARIZE only work inside COPY as a subquery.
          if (!isParserError(error)) throw error;
          await user.send(wrapped as string);
        }
        this.#check();
        return await db.copyFileToBuffer(file);
      } finally {
        await db.dropFile(file).catch(() => undefined);
      }
    });
  }
}
