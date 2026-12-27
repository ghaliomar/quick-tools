import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Data Query (query/): opening each format, queries, export, Cancel, a large file, the network
// policy, the Convert tab, saved state, layout and accessibility.

const fixtures = fileURLToPath(new URL('./fixtures/query/', import.meta.url));
const ALL = [
  'people.csv',
  'orders.tsv',
  'items.json',
  'events.ndjson',
  'sales.parquet',
  'book.xlsx',
];

const NO_NETWORK = 'This tool reads only opened files and never loads data from the internet.';
const NO_EXTENSIONS =
  'Extensions are turned off. Only the json and parquet extensions are available, loaded from this site.';

test.use({ viewport: { width: 1280, height: 900 } });
// DuckDB starts in each test; its first start includes compiling the WebAssembly module.
test.describe.configure({ timeout: 90_000 });

/** Opens the page and collects console errors and uncaught exceptions. */
async function open(page: Page, path = 'query/') {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Data Query' })).toBeVisible();
  return problems;
}

const sql = (page: Page) => page.getByLabel('SQL', { exact: true });
const status = (page: Page) => page.locator('.query-status');
const sqlError = (page: Page) => page.locator('#query-sql-error');
const result = (page: Page) => page.locator('.query-result');

type Upload = string | { name: string; mimeType: string; buffer: Buffer };

async function openFiles(page: Page, files: Upload[], button = 'Open files') {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  await (
    await chooser
  ).setFiles(files.map((f) => (typeof f === 'string' ? fixtures + f : f)) as string[]);
}

/** Runs a query and waits for it to finish, and the status line to match. */
async function run(page: Page, text: string, expected?: RegExp | string) {
  const before = Number(await status(page).getAttribute('data-done'));
  await sql(page).fill(text);
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(status(page)).toHaveAttribute('data-done', String(before + 1));
  if (expected !== undefined) await expect(status(page)).toHaveText(expected);
}

/** The rendered body rows of the result table. */
async function bodyRows(page: Page): Promise<string[][]> {
  return result(page)
    .locator('tbody tr:not(.query-spacer)')
    .evaluateAll((rows) =>
      rows.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? '')),
    );
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

test('does not load DuckDB until a file is opened', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const problems = await open(page);
  await page.waitForLoadState('networkidle');
  expect(requests.filter((u) => /duckdb|engine|\.wasm/.test(u))).toEqual([]);
  await expect(page.getByText('Each file becomes a table named after it.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('opens each format and queries it', async ({ page }) => {
  const problems = await open(page);
  await openFiles(page, ALL);
  // The first file's query is filled in and run.
  await expect(status(page)).toHaveText(/^4 rows · /);
  await expect(sql(page)).toHaveValue('SELECT * FROM people LIMIT 100');

  const names = page.locator('.query-table').getByLabel('Table name');
  await expect(names).toHaveCount(7);
  expect(
    await names.evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value)),
  ).toEqual(['people', 'orders', 'items', 'events', 'sales', 'book_people', 'book_totals']);
  await expect(page.locator('.query-table').first()).toContainText(
    '4 rows · 5 columns · from people.csv',
  );

  // Text with a comma, quotes, a line break and UTF-8; NULL shown apart from text; numbers right.
  const rows = await bodyRows(page);
  // Values are DuckDB's own text, so a DOUBLE of 88 reads 88.0.
  expect(rows[1]).toEqual(['2', 'Zoë "Z" Ölund', 'Malmö', '2023-11-02', '88.0']);
  expect(rows[2]).toEqual(['3', 'Line\nBreak', '東京', '2024-03-30', 'NULL']);
  await expect(result(page).locator('td.query-null')).toHaveCount(1);
  await expect(result(page).locator('thead th').nth(4)).toHaveClass(/query-num/);
  await expect(result(page).locator('thead th').first()).toContainText('BIGINT');

  for (const [table, count] of [
    ['orders', '4'],
    ['items', '3'],
    ['events', '5'],
    ['sales', '4'],
    ['book_people', '3'],
    ['book_totals', '2'],
  ]) {
    await run(page, `SELECT count(*) AS n FROM ${table}`, /^1 row · /);
    expect(await bodyRows(page)).toEqual([[count]]);
  }
  await run(page, 'SELECT * FROM sales ORDER BY amount DESC LIMIT 1', /^1 row/);
  expect(await bodyRows(page)).toEqual([['4', 'west', '300.10', '2024-01-03']]);
  await run(page, 'SELECT * FROM book_people', /^3 rows/);
  expect(await bodyRows(page)).toEqual([
    ['Ada', '2024-01-15', '3'],
    ['Zoë', '2023-11-02', 'NULL'],
    ['Bob', 'NULL', '12'],
  ]);
  expect(problems).toEqual([]);
});

test('joins tables, renames one and changes CSV settings', async ({ page }) => {
  const problems = await open(page);
  await openFiles(page, ['people.csv', 'orders.tsv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  await run(
    page,
    'SELECT p.name, sum(o.amount) AS total FROM people p JOIN orders o ON o.person_id = p.id GROUP BY ALL ORDER BY total DESC',
    /^3 rows/,
  );
  expect(await bodyRows(page)).toEqual([
    ['Zoë "Z" Ölund', '30.0'],
    ['Ada, Countess', '19.75'],
    ['Bob', '5.0'],
  ]);

  // Rename: a keyword is refused, a plain name works.
  const name = page.locator('.query-table').nth(1).getByLabel('Table name');
  await name.fill('select');
  await name.press('Enter');
  await expect(page.locator('.query-table').nth(1).locator('.ui-error').first()).toHaveText(
    '“select” is an SQL keyword.',
  );
  await name.fill('purchases');
  await name.press('Enter');
  await expect(page.locator('.query-table').nth(1).getByLabel('Table name')).toHaveValue(
    'purchases',
  );
  await run(page, 'SELECT count(*) FROM purchases', /^1 row/);

  // CSV settings: read every column as text.
  const people = page.locator('.query-table').first();
  await people.getByText('CSV settings').click();
  await people.getByLabel('Read every column as text').check();
  await people.getByText('Columns', { exact: true }).click();
  await expect(people.locator('.query-columns li').first()).toHaveText('id VARCHAR');
  expect(problems).toEqual([]);
});

test('exports the whole result', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  await run(page, 'SELECT * FROM people ORDER BY id', /^4 rows/);

  const save = async (label: string) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: label }).click();
    const d = await download;
    return { name: d.suggestedFilename(), bytes: readFileSync((await d.path()) ?? '') };
  };
  const csv = await save('Download CSV');
  expect(csv.name).toBe('people-result.csv');
  expect(csv.bytes.toString('utf8')).toBe(
    'id,name,city,joined,score\n' +
      '1,"Ada, Countess",London,2024-01-15,91.5\n' +
      '2,"Zoë ""Z"" Ölund",Malmö,2023-11-02,88.0\n' +
      '3,"Line\nBreak",東京,2024-03-30,\n' +
      '4,Bob,Paris,2022-07-01,72.25\n',
  );
  const json = await save('Download JSON');
  expect(json.name).toBe('people-result.json');
  expect(JSON.parse(json.bytes.toString('utf8'))).toHaveLength(4);
  const ndjson = await save('Download NDJSON');
  expect(ndjson.bytes.toString('utf8').trim().split('\n')).toHaveLength(4);
  const parquet = await save('Download Parquet');
  expect(parquet.name).toBe('people-result.parquet');
  expect(parquet.bytes.subarray(0, 4).toString('latin1')).toBe('PAR1');

  // The Parquet file reads back with the same rows.
  await openFiles(page, [
    { name: 'back.parquet', mimeType: 'application/octet-stream', buffer: parquet.bytes },
  ]);
  await expect(page.locator('.query-table')).toHaveCount(2);
  await run(page, 'SELECT * FROM back EXCEPT SELECT * FROM people', /^No rows/);
  await run(page, 'SELECT count(*) FROM back', /^1 row/);
  expect(await bodyRows(page)).toEqual([['4']]);

  await run(page, 'SELECT id, name FROM people WHERE id < 3 ORDER BY id', /^2 rows/);
  await page.getByRole('button', { name: 'Copy as TSV' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied as TSV' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'id\tname\n1\tAda, Countess\n2\t"Zoë ""Z"" Ölund"\n',
  );
  expect(problems).toEqual([]);
});

test('Cancel stops a long query', async ({ page }) => {
  const problems = await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  await sql(page).fill('SELECT sum(range) FROM range(10000000000)');
  await page.getByRole('button', { name: 'Run' }).click();
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeVisible();
  await expect(page.locator('.query-busy').filter({ hasText: 'Running…' })).toBeVisible();
  await cancel.click();
  await expect(status(page)).toHaveText('Cancelled.');
  await expect(cancel).toBeHidden();
  await run(page, 'SELECT count(*) FROM people', /^1 row/);
  expect(await bodyRows(page)).toEqual([['4']]);
  expect(problems).toEqual([]);
});

test('a CSV of 200,000 rows stays responsive', async ({ page }) => {
  const problems = await open(page);
  const cities = ['London', 'Paris', 'Malmö', '東京', 'Lagos'];
  const lines = ['id,city,score,note'];
  for (let i = 0; i < 200_000; i++)
    lines.push(`${i},${cities[i % 5]},${(i % 1000) / 10},"row ${i}, with a comma"`);
  const buffer = Buffer.from(lines.join('\n') + '\n');

  const started = Date.now();
  await openFiles(page, [{ name: 'big.csv', mimeType: 'text/csv', buffer }]);
  // Long tasks on the page's main thread from here on. Handing the file to the page is a long
  // task of the test itself, so the count starts after it.
  await page.evaluate(() => {
    const w = window as unknown as { longest: number };
    w.longest = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.longest = Math.max(w.longest, e.duration);
    }).observe({ type: 'longtask', buffered: false });
  });

  await expect(status(page)).toHaveText(/^100 rows/, { timeout: 60_000 });
  await expect(page.locator('.query-table')).toContainText('200,000 rows · 4 columns');

  await run(page, 'SELECT * FROM big', /^200,000 rows · .* · showing the first 1,000$/);
  // Only the rows in view are in the page.
  expect(await result(page).locator('tbody tr').count()).toBeLessThan(80);
  await page.locator('.query-result-scroll').evaluate((el) => (el.scrollTop = 1000 * 32));
  await expect(result(page).locator('tbody tr[aria-rowindex="1001"]')).toBeAttached();

  await run(
    page,
    'SELECT city, count(*) AS n, round(avg(score), 2) AS avg FROM big GROUP BY city ORDER BY city',
    /^5 rows/,
  );
  expect((await bodyRows(page))[0]).toEqual(['Lagos', '40000', '50.15']);
  const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest);
  test.info().annotations.push({
    type: 'large CSV',
    description: `${buffer.length} bytes; open, three queries: ${Date.now() - started} ms; longest main-thread task ${Math.round(longest)} ms`,
  });
  expect(longest).toBeLessThan(200);
  expect(problems).toEqual([]);
});

test('queries never reach another host', async ({ page, context }) => {
  // Chromium reports a request the policy refused as failed with "csp"; anything else that goes
  // to another host has left the browser (or would have, without the route below).
  const isOutside = (url: string) => /^https?:/.test(url) && new URL(url).hostname !== '127.0.0.1';
  const refused: string[] = [];
  const reached: string[] = [];
  context.on('requestfailed', (r) => {
    if (!isOutside(r.url())) return;
    (r.failure()?.errorText === 'csp' ? refused : reached).push(r.url());
  });
  context.on('requestfinished', (r) => {
    if (isOutside(r.url())) reached.push(r.url());
  });
  await context.route(
    (url) => isOutside(url.href),
    (route) => {
      reached.push(route.request().url());
      return route.abort('blockedbyclient');
    },
  );
  await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);

  for (const query of [
    "SELECT * FROM 'https://example.org/data.csv'",
    "SELECT * FROM read_csv('https://example.org/data.csv')",
    "SELECT * FROM read_parquet('https://example.org/data.parquet')",
    "SELECT * FROM read_json('http://example.org/data.json')",
    "COPY people TO 'https://example.org/upload.csv'",
  ]) {
    await run(page, query, '');
    await expect(sqlError(page)).toContainText('NetworkError');
    await expect(sqlError(page)).toContainText(NO_NETWORK);
  }
  for (const query of [
    'INSTALL httpfs',
    'LOAD httpfs',
    'FORCE INSTALL spatial',
    'SELECT 1; LOAD icu',
  ]) {
    await run(page, query, '');
    await expect(sqlError(page)).toHaveText(NO_EXTENSIONS);
    await expect(status(page)).toHaveText('');
  }
  // Settings are locked, so extensions cannot be turned back on.
  await run(page, 'SET autoload_known_extensions = true');
  await expect(sqlError(page)).toContainText('the configuration has been locked');
  // A function from an extension that is not loaded is not fetched.
  await run(page, 'SELECT st_point(1, 2)');
  await expect(sqlError(page)).toContainText(NO_EXTENSIONS);
  // ATTACH of an SQLite file makes DuckDB try to download sqlite_scanner: the policy refuses it.
  await run(page, "ATTACH 'https://example.org/data.db' AS remote (TYPE sqlite)");
  await expect(sqlError(page)).not.toHaveText('');
  await expect(status(page)).toHaveText('');
  // The settings stay locked with extension loading off.
  await run(
    page,
    "SELECT name, value FROM duckdb_settings() WHERE name IN ('autoinstall_known_extensions', 'autoload_known_extensions', 'lock_configuration') ORDER BY name",
    /^3 rows/,
  );
  expect(await bodyRows(page)).toEqual([
    ['autoinstall_known_extensions', 'false'],
    ['autoload_known_extensions', 'false'],
    ['lock_configuration', 'true'],
  ]);

  // The policy covers the page and workers started from blob: URLs, as DuckDB's is.
  const blocked = await page.evaluate(async () => {
    const page = await fetch('https://example.org/').then(
      () => 'fetched',
      () => 'blocked',
    );
    const inWorker = (source: string) => {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      return new Promise<string>((resolve) => {
        const w = new Worker(url);
        w.onmessage = (e: MessageEvent<string>) => resolve(e.data);
      });
    };
    const worker = await inWorker(
      `try { const x = new XMLHttpRequest(); x.open('GET', 'https://example.org/', false); x.send(); postMessage('fetched'); } catch (e) { postMessage('blocked'); }`,
    );
    const script = await inWorker(
      `try { importScripts('https://example.org/x.js'); postMessage('loaded'); } catch (e) { postMessage('blocked'); }`,
    );
    return { page, worker, script };
  });
  expect(blocked).toEqual({ page: 'blocked', worker: 'blocked', script: 'blocked' });
  expect(reached).toEqual([]);
  // Every refused request went to the hosts the queries named, or to DuckDB's extension site.
  expect(
    refused.filter((u) => !/^https?:\/\/(example\.org|extensions\.duckdb\.org)\//.test(u)),
  ).toEqual([]);
  expect(refused).toEqual(
    expect.arrayContaining([
      'https://example.org/data.csv',
      'https://example.org/data.parquet',
      'http://example.org/data.json',
      'https://example.org/upload.csv',
      'https://example.org/',
    ]),
  );
});

test('shows ENUM, HUGEINT, BIT and nanosecond timestamps as DuckDB prints them', async ({
  page,
}) => {
  const problems = await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  await run(
    page,
    "CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy'); SELECT 'ok'::mood AS m, 170141183460469231731687303715884105727::HUGEINT AS h, '10110'::BIT AS b, TIMESTAMP_NS '2024-01-02 03:04:05.123456789' AS ns",
    /^1 row/,
  );
  expect(await bodyRows(page)).toEqual([
    ['ok', '170141183460469231731687303715884105727', '10110', '2024-01-02 03:04:05.123456789'],
  ]);
  expect(await result(page).locator('.query-col-type').allTextContents()).toEqual([
    "ENUM('sad', 'ok', 'happy')",
    'HUGEINT',
    'BIT',
    'TIMESTAMP_NS',
  ]);
  await expect(result(page).locator('thead th').nth(1)).toHaveClass(/query-num/);
  // INSERT … RETURNING cannot be a subquery, so its values are printed from Arrow.
  await run(
    page,
    "CREATE TABLE moods (m mood, t TIMESTAMP_NS); INSERT INTO moods VALUES ('happy', TIMESTAMP_NS '2024-01-02 03:04:05.000000001') RETURNING *",
    /^1 row/,
  );
  expect(await bodyRows(page)).toEqual([['happy', '2024-01-02 03:04:05.000000001']]);
  expect(problems).toEqual([]);
});

test('exports DESCRIBE and SUMMARIZE results', async ({ page }) => {
  const problems = await open(page);
  await openFiles(page, ['orders.tsv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  const save = async (label: string) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: label }).click();
    return readFileSync((await (await download).path()) ?? '', 'utf8');
  };
  await run(page, 'DESCRIBE orders', /^3 rows/);
  const describe = await save('Download CSV');
  expect(describe.split('\n')[0]).toBe('column_name,column_type,null,key,default,extra');
  expect(describe).toContain('amount,DOUBLE');
  await run(page, 'SUMMARIZE orders', /^3 rows/);
  const summary = JSON.parse(await save('Download JSON')) as { column_name: string }[];
  expect(summary.map((r) => r.column_name)).toEqual(['order_id', 'person_id', 'amount']);
  await expect(sqlError(page)).toHaveText('');
  expect(problems).toEqual([]);
});

test('error lines, repeated column names and whole-statement exports', async ({ page }) => {
  const problems = await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);

  // Errors quote the statement as typed, with the caret under the right place.
  await run(page, 'SELECT nope');
  const binder = (await sqlError(page).textContent()) ?? '';
  expect(binder).toContain('Binder Error');
  expect(binder).not.toContain('COLUMNS(*)');
  expect(binder).not.toContain('DESCRIBE');
  expect(binder).toContain('LINE 1: SELECT nope\n               ^');
  expect(binder.match(/LINE 1:/g)).toHaveLength(1);
  await run(page, "SELECT 'x'::INT");
  const conversion = (await sqlError(page).textContent()) ?? '';
  expect(conversion).toContain('Conversion Error');
  expect(conversion).not.toMatch(/COLUMNS\(\*\)|DESCRIBE SELECT/);

  // Repeated names stay as they are, as in an export.
  await run(page, 'SELECT 1 AS a, 2 AS a', /^1 row/);
  expect(await result(page).locator('.query-col-name').allTextContents()).toEqual(['a', 'a']);

  const save = async (label: string) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: label }).click();
    return readFileSync((await (await download).path()) ?? '', 'utf8');
  };
  // INSERT … RETURNING runs once; Export writes the rows already read.
  await run(
    page,
    "CREATE TABLE notes (id INTEGER, body VARCHAR); INSERT INTO notes VALUES (1, 'a'), (2, 'b') RETURNING *",
    /^2 rows/,
  );
  expect(await save('Download CSV')).toBe('id,body\n1,a\n2,b\n');
  expect(JSON.parse(await save('Download JSON'))).toEqual([
    { id: 1, body: 'a' },
    { id: 2, body: 'b' },
  ]);
  await expect(sqlError(page)).toHaveText('');
  await run(page, 'SELECT count(*) FROM notes', /^1 row/);
  expect(await bodyRows(page)).toEqual([['2']]);
  // CALL exports the same way, and the helper table never shows in the list.
  await run(page, "CALL pragma_table_info('notes')", /^2 rows/);
  const info = await save('Download CSV');
  expect(info.split('\n')[0]).toBe('cid,name,type,notnull,dflt_value,pk');
  await expect(page.locator('.query-table').getByLabel('Table name')).toHaveCount(2);

  await run(page, 'PREPARE p AS LOAD httpfs');
  await expect(sqlError(page)).toHaveText(NO_EXTENSIONS);
  expect(problems).toEqual([]);
});

test('exporting a whole-statement result leaves tables of the same name alone', async ({
  page,
}) => {
  const problems = await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  const names = [
    '__quick_tools_export',
    '__quick_tools_export_1',
    '__quick_tools_export_2',
    '__quick_tools_export_3',
  ];
  await run(page, names.map((n, i) => `CREATE TABLE ${n} AS SELECT ${i} AS keep`).join('; '));
  const save = async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV' }).click();
    return readFileSync((await (await download).path()) ?? '', 'utf8');
  };
  await run(page, "CALL pragma_table_info('people')", /^5 rows/);
  expect((await save()).split('\n')[0]).toBe('cid,name,type,notnull,dflt_value,pk');
  expect((await save()).split('\n')).toHaveLength(7);
  await expect(sqlError(page)).toHaveText('');
  const listed = page.locator('.query-table').getByLabel('Table name');
  await expect(listed).toHaveCount(5);
  expect(
    await listed.evaluateAll((i) => i.map((x) => (x as HTMLInputElement).value).sort()),
  ).toEqual([...names, 'people'].sort());
  await run(
    page,
    names.map((n) => `SELECT keep FROM ${n}`).join(' UNION ALL ') + ' ORDER BY 1',
    /^4 rows/,
  );
  expect(await bodyRows(page)).toEqual([['0'], ['1'], ['2'], ['3']]);
  expect(problems).toEqual([]);
});

test('Cancel starts DuckDB again when a query cannot be interrupted', async ({ page }) => {
  test.setTimeout(150_000);
  const problems = await open(page);
  await openFiles(page, ['people.csv', 'book.xlsx']);
  await expect(status(page)).toHaveText(/^4 rows/);
  await run(page, 'CREATE TABLE keep AS SELECT 1 AS x');
  await expect(page.locator('.query-table')).toHaveCount(4);
  // One long regular expression call, which DuckDB checks for cancellation only at its end.
  await sql(page).fill("SELECT length(regexp_replace(repeat('ab', 150000000), 'a', 'c', 'g'))");
  await page.getByRole('button', { name: 'Run' }).click();
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeVisible();
  await page.waitForTimeout(500);
  const started = Date.now();
  await cancel.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'DuckDB was started again' }),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(status(page)).toHaveText('Cancelled.');
  await expect(page.getByRole('button', { name: 'Run' })).toBeEnabled();
  expect(Date.now() - started).toBeLessThan(30_000);
  // The opened files are back, the table made by a query is gone.
  const names = page.locator('.query-table').getByLabel('Table name');
  await expect(names).toHaveCount(3);
  expect(await names.evaluateAll((i) => i.map((x) => (x as HTMLInputElement).value))).toEqual([
    'people',
    'book_people',
    'book_totals',
  ]);
  await run(page, 'SELECT count(*) FROM people', /^1 row/);
  expect(await bodyRows(page)).toEqual([['4']]);
  await run(page, 'SELECT count(*) FROM book_people', /^1 row/);
  expect(await bodyRows(page)).toEqual([['3']]);
  await run(page, 'SELECT * FROM keep');
  await expect(sqlError(page)).toContainText('Table with name keep does not exist');
  // The settings are locked again after the restart.
  await run(
    page,
    "SELECT value FROM duckdb_settings() WHERE name = 'autoload_known_extensions'",
    /^1 row/,
  );
  expect(await bodyRows(page)).toEqual([['false']]);
  expect(problems).toEqual([]);
});

test('lists refused files dropped with accepted ones', async ({ page }) => {
  await open(page);
  const drop = page.locator('.query-files .ui-drop');
  const data = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['a,b\n1,2\n'], 'ok.csv', { type: 'text/csv' }));
    dt.items.add(new File(['x'], 'old.xls', { type: 'application/vnd.ms-excel' }));
    dt.items.add(new File(['x'], 'photo.png', { type: 'image/png' }));
    return dt;
  });
  await drop.dispatchEvent('drop', { dataTransfer: data });
  await expect(status(page)).toHaveText(/^1 row/, { timeout: 60_000 });
  await expect(page.locator('.query-notes li')).toHaveText([
    'old.xls: .xls files can’t be read here. Save it as .xlsx or CSV.',
    'photo.png: not a CSV, TSV, JSON, NDJSON, Parquet or Excel (.xlsx) file.',
  ]);
  await expect(page.locator('.query-table')).toHaveCount(1);
});

test('Convert tab round trips JSON, YAML and TOML', async ({ page }) => {
  const problems = await open(page);
  await page.getByRole('tab', { name: 'Convert' }).click();
  const input = page.getByLabel('Input', { exact: true });
  const to = page.getByLabel('To', { exact: true });
  const output = (label: string) => page.getByLabel(`${label} output`, { exact: true });
  const data = {
    title: 'Example',
    owner: { name: 'Tom', tags: ['a', 'b'] },
    servers: [
      { name: 'alpha', port: 8001, enabled: true },
      { name: 'beta', port: 8002, enabled: false },
    ],
  };
  await input.fill(JSON.stringify(data));
  await to.selectOption('YAML');
  await expect(page.getByText('Detected: JSON')).toBeVisible();
  await expect(output('YAML')).toHaveValue(/^title: Example\nowner:\n {2}name: Tom/);
  const yaml = await output('YAML').inputValue();

  await input.fill(yaml);
  await to.selectOption('TOML');
  await expect(page.getByText('Detected: YAML')).toBeVisible();
  await expect(output('TOML')).toHaveValue(/^title = "Example"\n/);
  const toml = await output('TOML').inputValue();

  await input.fill(toml);
  await to.selectOption('JSON');
  await expect(page.getByText('Detected: TOML')).toBeVisible();
  expect(JSON.parse(await output('JSON').inputValue())).toEqual(data);

  // What TOML cannot hold.
  await input.fill('{"a": 1, "b": null}');
  await to.selectOption('TOML');
  await expect(page.getByRole('list', { name: 'Notes' })).toHaveText(
    'TOML has no null, so these keys were left out: b.',
  );
  await input.fill('[1, 2]');
  await expect(page.locator('.ui-error').filter({ hasText: 'TOML needs a table' })).toBeVisible();
  await expect(output('TOML')).toHaveAttribute('aria-invalid', 'true');

  // A bad input is marked on the input.
  await input.fill('{"a": ');
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  // Open a file and download under its name.
  await openFiles(
    page,
    [{ name: 'config.yaml', mimeType: '', buffer: Buffer.from('name: demo\nport: 80\n') }],
    'Open file',
  );
  await expect(output('TOML')).toHaveValue('name = "demo"\nport = 80\n');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('config.toml');
  expect(problems).toEqual([]);
});

test('keeps the SQL and Convert settings, not the data', async ({ page }) => {
  await open(page);
  await sql(page).fill('SELECT 42 AS answer');
  await page.getByRole('tab', { name: 'Convert' }).click();
  await page.getByLabel('From', { exact: true }).selectOption('TOML');
  await page.getByLabel('To', { exact: true }).selectOption('JSON');
  await page.getByLabel('Input', { exact: true }).fill('secret = "x"');
  await page.waitForTimeout(500);
  const stored = await page.evaluate(() => localStorage.getItem('quick-tools:query'));
  expect(JSON.parse(stored ?? '{}')).toEqual({
    tab: 'convert',
    sql: 'SELECT 42 AS answer',
    from: 'toml',
    to: 'json',
  });
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Convert' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('toml');
  await expect(page.getByLabel('Input', { exact: true })).toHaveValue('');
  await page.getByRole('tab', { name: 'Query' }).click();
  await expect(sql(page)).toHaveValue('SELECT 42 AS answer');
  // A query runs without opening a file.
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(status(page)).toHaveText(/^1 row/);
});

test('refuses spreadsheet formats it cannot read', async ({ page }) => {
  await open(page);
  await openFiles(page, [
    { name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') },
  ]);
  await expect(page.locator('.query-notes')).toHaveText(
    'old.xls: .xls files can’t be read here. Save it as .xlsx or CSV.',
  );
  await expect(page.locator('.query-table')).toHaveCount(0);
});

test('fits a 390 px wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await openFiles(page, ['people.csv']);
  await expect(status(page)).toHaveText(/^4 rows/);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  const box = await page.locator('.query-result-scroll').boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`passes an axe check in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await open(page);
    await openFiles(page, ['people.csv']);
    await expect(status(page)).toHaveText(/^4 rows/);
    await page.locator('.query-table').first().getByText('Columns', { exact: true }).click();
    expect(await axe(page)).toEqual([]);
    await run(page, 'SELECT nope');
    await expect(sqlError(page)).toContainText('Binder Error');
    expect(await axe(page)).toEqual([]);
    await page.getByRole('tab', { name: 'Convert' }).click();
    await page.getByLabel('Input', { exact: true }).fill('a: 1\nb: null\n');
    await page.getByLabel('To', { exact: true }).selectOption('TOML');
    expect(await axe(page)).toEqual([]);
  });
}
