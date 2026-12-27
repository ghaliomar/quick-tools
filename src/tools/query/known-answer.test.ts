import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tableToIPC, type RecordBatch } from 'apache-arrow';
import readXlsxFile from 'read-excel-file/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  openDuckDB,
  type Bindings,
  type Connection,
} from '../../../tests/fixtures/query/duckdb.ts';
import { arrowTable, sheetColumns, type Cell } from './excel';
import { isParserError } from './errors';
import { batchRows, isNumericTypeName, resultColumns } from './format';
import { tableName } from './names';
import {
  copyStatements,
  countStatement,
  createView,
  DEFAULT_CSV,
  describeStatement,
  displayStatement,
  type Reader,
} from './sql';

// Fixed queries against DuckDB-Wasm in Node, over the committed fixtures in tests/fixtures/query/
// (written by `npm run fixtures:query`), with the page's SQL, Excel and formatting code.

const fixtures = join(import.meta.dirname, '../../../tests/fixtures/query');
const read = (name: string) => new Uint8Array(readFileSync(join(fixtures, name)));

let db: Bindings;
let conn: Connection;
let out: string;
let exports = 0;

const files: [string, Reader][] = [
  ['people.csv', { kind: 'csv', options: DEFAULT_CSV }],
  ['orders.tsv', { kind: 'csv', options: DEFAULT_CSV }],
  ['items.json', { kind: 'json' }],
  ['events.ndjson', { kind: 'ndjson' }],
  ['sales.parquet', { kind: 'parquet' }],
];

/** Column names and types, as the table list shows them. */
function describeTable(name: string): string[] {
  return conn
    .query(`DESCRIBE "${name}"`)
    .toArray()
    .map((r: { column_name: string; column_type: string }) => `${r.column_name} ${r.column_type}`);
}

/** The rows of a query as the result table shows them. */
function rows(sql: string): (string | null)[][] {
  const table = conn.query(sql);
  return table.batches.flatMap((b: RecordBatch) => batchRows(b, 1000));
}

/** Runs the page's COPY statements and returns the file. In Node, COPY writes to disk. */
function exported(sql: string, format: Parameters<typeof copyStatements>[2]): Uint8Array {
  const file = join(out, `result-${++exports}.${format}`);
  const [plain, wrapped] = copyStatements(sql, file, format);
  try {
    conn.query(plain as string);
  } catch (error) {
    // As on the page: only a statement that cannot be parsed inside COPY is wrapped.
    if (!isParserError(error)) throw error;
    conn.query(wrapped as string);
  }
  return new Uint8Array(readFileSync(file));
}

/** What the result table shows: DuckDB's types by name and its text for each value. */
function display(sql: string): { types: string[]; rows: (string | null)[][] } {
  const types = conn
    .query(describeStatement(sql))
    .toArray()
    .map((r: { column_name: string; column_type: string }) => `${r.column_name} ${r.column_type}`);
  return { types, rows: rows(displayStatement(sql)) };
}

beforeAll(async () => {
  ({ db, conn } = await openDuckDB());
  out = mkdtempSync(join(tmpdir(), 'quick-tools-query-'));
  const taken: string[] = [];
  for (const [file, reader] of files) {
    db.registerFileBuffer(file, read(file));
    const name = tableName(file, taken);
    taken.push(name);
    conn.query(createView(name, file, reader));
  }
  const sheets = await readXlsxFile(Buffer.from(read('book.xlsx')));
  for (const { sheet, data } of sheets) {
    const columns = sheetColumns(data as Cell[][]);
    if (!columns) continue;
    const name = tableName('book.xlsx', taken, sheet);
    taken.push(name);
    // Serialized here: the blocking build's own Apache Arrow (CommonJS) does not know tables made
    // by the ES module the page uses.
    conn.insertArrowFromIPCStream(tableToIPC(arrowTable(columns), 'stream'), {
      name,
      create: true,
    });
  }
}, 60_000);

afterAll(() => {
  rmSync(out, { recursive: true, force: true });
});

describe('opened files', () => {
  it('detects the columns and types of each format', () => {
    expect(describeTable('people')).toEqual([
      'id BIGINT',
      'name VARCHAR',
      'city VARCHAR',
      'joined DATE',
      'score DOUBLE',
    ]);
    expect(describeTable('orders')).toEqual([
      'order_id BIGINT',
      'person_id BIGINT',
      'amount DOUBLE',
    ]);
    expect(describeTable('items')).toEqual([
      'sku VARCHAR',
      'title VARCHAR',
      'price DOUBLE',
      'tags VARCHAR[]',
    ]);
    // JSON has no timestamps: DuckDB keeps ISO text without an offset as text.
    expect(describeTable('events')).toEqual(['person_id BIGINT', 'event VARCHAR', 'at VARCHAR']);
    expect(describeTable('sales')).toEqual([
      'person_id INTEGER',
      'region VARCHAR',
      'amount DECIMAL(10,2)',
      'day DATE',
    ]);
    expect(describeTable('book_people')).toEqual(['name VARCHAR', 'born DATE', 'visits INTEGER']);
    expect(describeTable('book_totals')).toEqual([
      'region VARCHAR',
      'total DOUBLE',
      'closed BOOLEAN',
    ]);
  });

  it('counts rows', () => {
    const counts = Object.fromEntries(
      ['people', 'orders', 'items', 'events', 'sales', 'book_people', 'book_totals'].map((t) => [
        t,
        rows(countStatement(`FROM ${t}`))[0]?.[0],
      ]),
    );
    expect(counts).toEqual({
      people: '4',
      orders: '4',
      items: '3',
      events: '5',
      sales: '4',
      book_people: '3',
      book_totals: '2',
    });
  });

  it('reads quoted fields, line breaks and UTF-8 text', () => {
    expect(rows('SELECT * FROM people ORDER BY id')).toEqual([
      ['1', 'Ada, Countess', 'London', '2024-01-15', '91.5'],
      ['2', 'Zoë "Z" Ölund', 'Malmö', '2023-11-02', '88'],
      ['3', 'Line\nBreak', '東京', '2024-03-30', null],
      ['4', 'Bob', 'Paris', '2022-07-01', '72.25'],
    ]);
  });

  it('reads Excel dates, empty cells, decimals and lists', () => {
    expect(rows('SELECT * FROM book_people')).toEqual([
      ['Ada', '2024-01-15', '3'],
      ['Zoë', '2023-11-02', null],
      ['Bob', null, '12'],
    ]);
    expect(rows('SELECT * FROM book_totals')).toEqual([
      ['north', '165.75', 'true'],
      ['south', '80', 'false'],
    ]);
    expect(rows('SELECT amount, day FROM sales ORDER BY amount')).toEqual([
      ['45.25', '2024-01-03'],
      ['80.00', '2024-01-02'],
      ['120.50', '2024-01-01'],
      ['300.10', '2024-01-03'],
    ]);
    expect(rows('SELECT sku, tags FROM items')).toEqual([
      ['A-1', '[office, wood]'],
      ['B-2', '[office]'],
      ['C-3', '[]'],
    ]);
    expect(rows('SELECT "at"::TIMESTAMP AS t FROM events LIMIT 1')).toEqual([
      ['2024-05-01 10:00:00'],
    ]);
  });

  it('joins tables from different formats', () => {
    const sql = `
      SELECT p.name, sum(o.amount) AS orders, count(DISTINCT e.event) AS events, any_value(b.visits) AS visits
      FROM people p
      JOIN orders o ON o.person_id = p.id
      LEFT JOIN events e ON e.person_id = p.id
      LEFT JOIN book_people b ON b.name = split_part(p.name, ',', 1)
      GROUP BY p.name ORDER BY p.name`;
    const table = conn.query(sql);
    expect(resultColumns(table.schema.fields).map((c) => `${c.name} ${c.type}`)).toEqual([
      'name VARCHAR',
      'orders DOUBLE',
      'events BIGINT',
      'visits INTEGER',
    ]);
    expect(rows(sql)).toEqual([
      ['Ada, Countess', '39.5', '2', '3'],
      ['Bob', '5', '1', '12'],
      ['Zoë "Z" Ölund', '30', '1', null],
    ]);
  });
});

describe('settings', () => {
  it('turns extension loading off and locks the settings', () => {
    expect(
      rows(
        "SELECT name, value FROM duckdb_settings() WHERE name IN ('autoinstall_known_extensions', 'autoload_known_extensions', 'allow_community_extensions', 'lock_configuration') ORDER BY name",
      ),
    ).toEqual([
      ['allow_community_extensions', 'false'],
      ['autoinstall_known_extensions', 'false'],
      ['autoload_known_extensions', 'false'],
      ['lock_configuration', 'true'],
    ]);
    expect(() => conn.query('SET autoload_known_extensions = true')).toThrow(/locked/);
  });
});

describe('result table', () => {
  it('shows the types and values DuckDB prints', () => {
    conn.query("CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy')");
    expect(
      display(
        "SELECT 'ok'::mood AS m, 170141183460469231731687303715884105727::HUGEINT AS h, '10110'::BIT AS b, TIMESTAMP_NS '2024-01-02 03:04:05.123456789' AS ns, TIMETZ '01:02:03+05' AS tz, 88::DOUBLE AS d, NULL AS n, MAP {'k': [1, 2]} AS mp",
      ),
    ).toEqual({
      types: [
        "m ENUM('sad', 'ok', 'happy')",
        'h HUGEINT',
        'b BIT',
        'ns TIMESTAMP_NS',
        'tz TIME WITH TIME ZONE',
        'd DOUBLE',
        'n INTEGER',
        'mp MAP(VARCHAR, INTEGER[])',
      ],
      rows: [
        [
          'ok',
          '170141183460469231731687303715884105727',
          '10110',
          '2024-01-02 03:04:05.123456789',
          '01:02:03+05',
          '88.0',
          null,
          '{k=[1, 2]}',
        ],
      ],
    });
    expect(isNumericTypeName('HUGEINT')).toBe(true);
    expect(isNumericTypeName('DECIMAL(10,2)')).toBe(true);
    expect(isNumericTypeName('BIT')).toBe(false);
  });

  it('keeps the order of an ordered query and reads DESCRIBE and SUMMARIZE', () => {
    expect(display('SELECT id FROM people ORDER BY id DESC').rows).toEqual([
      ['4'],
      ['3'],
      ['2'],
      ['1'],
    ]);
    expect(display('SUMMARIZE orders').types[0]).toBe('column_name VARCHAR');
    expect(display('DESCRIBE orders').rows.map((r) => r[0])).toEqual([
      'order_id',
      'person_id',
      'amount',
    ]);
  });

  it('prints raw values from Arrow when a statement is not a subquery', () => {
    expect(() => conn.query(describeStatement("CALL pragma_table_info('orders')"))).toThrow();
    const table = conn.query(
      "SELECT 'ok'::mood AS m, TIMESTAMP_NS '2024-01-02 03:04:05.123456789' AS ns",
    );
    expect(table.batches.flatMap((b: RecordBatch) => batchRows(b, 10))).toEqual([
      ['ok', '2024-01-02 03:04:05.123456789'],
    ]);
  });
});

describe('export', () => {
  it('writes CSV byte for byte', () => {
    const csv = new TextDecoder().decode(exported('SELECT * FROM people ORDER BY id', 'csv'));
    expect(csv).toBe(
      'id,name,city,joined,score\n' +
        '1,"Ada, Countess",London,2024-01-15,91.5\n' +
        '2,"Zoë ""Z"" Ölund",Malmö,2023-11-02,88.0\n' +
        '3,"Line\nBreak",東京,2024-03-30,\n' +
        '4,Bob,Paris,2022-07-01,72.25\n',
    );
  });

  it('writes TSV for spreadsheets', () => {
    const tsv = new TextDecoder().decode(
      exported('SELECT id, name FROM people WHERE id < 3', 'tsv'),
    );
    expect(tsv).toBe('id\tname\n1\tAda, Countess\n2\t"Zoë ""Z"" Ölund"\n');
  });

  it('writes JSON and NDJSON', () => {
    const json = new TextDecoder().decode(exported('SELECT sku, price, tags FROM items', 'json'));
    expect(JSON.parse(json)).toEqual([
      { sku: 'A-1', price: 0.5, tags: ['office', 'wood'] },
      { sku: 'B-2', price: 3.25, tags: ['office'] },
      { sku: 'C-3', price: 19.99, tags: [] },
    ]);
    const ndjson = new TextDecoder().decode(exported('SELECT region FROM book_totals', 'ndjson'));
    expect(ndjson).toBe('{"region":"north"}\n{"region":"south"}\n');
  });

  it('writes Parquet that reads back the same', () => {
    const parquet = exported('SELECT * FROM sales ORDER BY day, person_id', 'parquet');
    expect(new TextDecoder().decode(parquet.slice(0, 4))).toBe('PAR1');
    db.registerFileBuffer('back.parquet', parquet);
    expect(rows("SELECT * FROM read_parquet('back.parquet')")).toEqual(
      rows('SELECT * FROM sales ORDER BY day, person_id'),
    );
    expect(describeTable('sales')).toEqual(
      conn
        .query("DESCRIBE SELECT * FROM read_parquet('back.parquet')")
        .toArray()
        .map(
          (r: { column_name: string; column_type: string }) => `${r.column_name} ${r.column_type}`,
        ),
    );
  });

  it('exports SUMMARIZE through the wrapped COPY', () => {
    const csv = new TextDecoder().decode(exported('SUMMARIZE orders', 'csv'));
    expect(csv.split('\n')[0]).toMatch(/^column_name,column_type,min,max,/);
    expect(csv.split('\n')).toHaveLength(5);
  });

  it('exports DESCRIBE through the wrapped COPY', () => {
    const csv = new TextDecoder().decode(exported('DESCRIBE orders', 'csv'));
    expect(csv.split('\n')[0]).toBe('column_name,column_type,null,key,default,extra');
    expect(csv).toContain('amount,DOUBLE');
  });
});
