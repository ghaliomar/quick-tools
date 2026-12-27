import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type * as Blocking from '@duckdb/duckdb-wasm/blocking';
import { SETTINGS } from '../../../src/tools/query/limits.ts';

// DuckDB-Wasm in Node, through the package's blocking build, for the fixture script and the
// known-answer tests of the Data Query tool. It runs the same `eh` WebAssembly module as the page,
// with the same json and parquet extensions and the same settings.
//
// The Node build loads an extension from ~/.duckdb/extensions/extensions.duckdb.org/<version>/
// <platform>/ and downloads it there when it is missing. To keep the tests off the network, HOME
// points at a temporary folder holding the extensions committed in src/tools/query/extensions/
// while they load.

const require = createRequire(import.meta.url);
const duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs') as typeof Blocking;
const root = join(import.meta.dirname, '../../..');

export type Bindings = Awaited<ReturnType<typeof Blocking.createDuckDB>>;
export type Connection = ReturnType<Bindings['connect']>;

/** The DuckDB version the extensions were built for, as in their folder names. */
export const DUCKDB_VERSION = 'v1.4.3';

/** Opens an in-memory database with the json and parquet extensions loaded. */
export async function openDuckDB(): Promise<{ db: Bindings; conn: Connection }> {
  const dist = dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
  const bundle = (name: string) => ({ mainModule: join(dist, name), mainWorker: '' });
  const db = await duckdb.createDuckDB(
    { mvp: bundle('duckdb-mvp.wasm'), eh: bundle('duckdb-eh.wasm') },
    new duckdb.VoidLogger(),
    duckdb.NODE_RUNTIME,
  );
  await db.instantiate();
  db.open({});
  const conn = db.connect();

  const home = mkdtempSync(join(tmpdir(), 'quick-tools-duckdb-'));
  const folder = join(home, '.duckdb/extensions/extensions.duckdb.org', DUCKDB_VERSION, 'wasm_eh');
  mkdirSync(folder, { recursive: true });
  const saved = process.env.HOME;
  try {
    process.env.HOME = home;
    for (const name of ['json', 'parquet']) {
      const file = `${name}.duckdb_extension.wasm`;
      copyFileSync(join(root, 'src/tools/query/extensions', file), join(folder, file));
      conn.query(`LOAD ${name}`);
    }
  } finally {
    process.env.HOME = saved;
    rmSync(home, { recursive: true, force: true });
  }
  for (const sql of SETTINGS) conn.query(sql);
  return { db, conn };
}
