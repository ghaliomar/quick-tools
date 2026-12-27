import { describe, expect, it } from 'vitest';
import {
  copyStatements,
  countStatement,
  createView,
  DEFAULT_CSV,
  describeStatement,
  displayStatement,
  firstTable,
  isExtensionStatement,
  quoteIdent,
  quoteString,
  readCall,
  splitStatements,
  starterQuery,
  trimStatement,
} from './sql';

describe('splitStatements', () => {
  it('splits at semicolons and drops empty statements', () => {
    expect(splitStatements('SELECT 1; SELECT 2;;\n')).toEqual(['SELECT 1', 'SELECT 2']);
    expect(splitStatements('  ')).toEqual([]);
  });

  it('ignores semicolons in strings, quoted names, dollar quotes and comments', () => {
    expect(
      splitStatements(`SELECT 'a;b', "c;d" FROM t; -- x; y
SELECT $$e;f$$, $tag$g;h$tag$; /* i; j */ SELECT 3`),
    ).toEqual([
      `SELECT 'a;b', "c;d" FROM t`,
      `-- x; y\nSELECT $$e;f$$, $tag$g;h$tag$`,
      '/* i; j */ SELECT 3',
    ]);
  });

  it('reads doubled quotes and E-string escapes', () => {
    expect(splitStatements(`SELECT 'it''s;'; SELECT E'a\\';b'; SELECT 2`)).toEqual([
      `SELECT 'it''s;'`,
      `SELECT E'a\\';b'`,
      'SELECT 2',
    ]);
  });

  it('leaves out statements holding only comments', () => {
    expect(splitStatements('SELECT 1; -- done\n')).toEqual(['SELECT 1']);
    expect(splitStatements('/* nothing */')).toEqual([]);
  });

  it('treats $1 as a parameter, not a dollar quote', () => {
    expect(splitStatements('SELECT $1; SELECT 2')).toEqual(['SELECT $1', 'SELECT 2']);
  });
});

describe('quoting', () => {
  it('doubles quotes', () => {
    expect(quoteString("it's")).toBe("'it''s'");
    expect(quoteIdent('my "t"')).toBe('"my ""t"""');
  });
});

describe('readers', () => {
  it('passes CSV overrides to read_csv', () => {
    expect(readCall('a.csv', { kind: 'csv', options: DEFAULT_CSV })).toBe("read_csv('a.csv')");
    expect(
      readCall("o'k.tsv", {
        kind: 'csv',
        options: { delimiter: 'tab', header: 'no', allText: true },
      }),
    ).toBe("read_csv('o''k.tsv', delim = '\t', header = false, all_varchar = true)");
  });

  it('reads JSON, NDJSON and Parquet', () => {
    expect(readCall('a.json', { kind: 'json' })).toBe("read_json('a.json')");
    expect(readCall('a.jsonl', { kind: 'ndjson' })).toBe(
      "read_json('a.jsonl', format = 'newline_delimited')",
    );
    expect(readCall('a.parquet', { kind: 'parquet' })).toBe("read_parquet('a.parquet')");
  });

  it('makes a view', () => {
    expect(createView('sales', 'sales.parquet', { kind: 'parquet' })).toBe(
      `CREATE OR REPLACE VIEW "sales" AS SELECT * FROM read_parquet('sales.parquet')`,
    );
  });
});

describe('export and count', () => {
  it('copies the statement, then the statement wrapped in a SELECT', () => {
    expect(copyStatements('SELECT 1;', 'x.csv', 'csv')).toEqual([
      "COPY (SELECT 1\n) TO 'x.csv' (FORMAT csv, HEADER true, DELIMITER ',')",
      "COPY (SELECT * FROM (SELECT 1\n)) TO 'x.csv' (FORMAT csv, HEADER true, DELIMITER ',')",
    ]);
    expect(copyStatements('DESCRIBE t', 'x.json', 'json')[1]).toBe(
      "COPY (SELECT * FROM (DESCRIBE t\n)) TO 'x.json' (FORMAT json, ARRAY true)",
    );
    expect(copyStatements('FROM t', 'x.parquet', 'parquet')[0]).toContain('(FORMAT parquet)');
    expect(copyStatements('FROM t', 'x.ndjson', 'ndjson')[0]).toContain('(FORMAT json)');
    expect(copyStatements('FROM t', 'x.tsv', 'tsv')[0]).toContain("DELIMITER '\t'");
  });

  it('keeps a comment at the end from hiding the closing parenthesis', () => {
    expect(countStatement('SELECT 1 -- note')).toBe(
      'SELECT count(*) AS n FROM (SELECT 1 -- note\n)',
    );
    expect(trimStatement('SELECT 1; ')).toBe('SELECT 1');
  });
});

describe('isExtensionStatement', () => {
  it('finds INSTALL and LOAD after comments', () => {
    expect(isExtensionStatement('INSTALL httpfs')).toBe(true);
    expect(isExtensionStatement('force install spatial')).toBe(true);
    expect(isExtensionStatement('  -- x\n/* y */ LOAD httpfs')).toBe(true);
    expect(isExtensionStatement('UPDATE EXTENSIONS')).toBe(true);
    expect(isExtensionStatement('PREPARE p AS LOAD httpfs')).toBe(true);
    expect(isExtensionStatement('PREPARE p AS SELECT 1')).toBe(false);
    expect(isExtensionStatement('SELECT * FROM loads')).toBe(false);
    expect(isExtensionStatement("SELECT 'LOAD x'")).toBe(false);
  });
});

describe('starterQuery', () => {
  it('quotes names only when needed', () => {
    expect(starterQuery('sales_2024')).toBe('SELECT * FROM sales_2024 LIMIT 100');
    expect(starterQuery('Sales')).toBe('SELECT * FROM "Sales" LIMIT 100');
  });
});

describe('firstTable', () => {
  it('finds the first table read', () => {
    expect(firstTable('SELECT * FROM people ORDER BY id')).toBe('people');
    expect(firstTable('select a from "My ""T""" join b using (x)')).toBe('My "T"');
    expect(firstTable("SELECT 'from x' AS s FROM orders")).toBe('orders');
    expect(firstTable('-- from notes\nFROM sales')).toBe('sales');
    expect(firstTable("SELECT * FROM read_csv('a.csv')")).toBeNull();
    expect(firstTable('SELECT 42')).toBeNull();
  });
});

describe('nested block comments', () => {
  it('ends a block comment only where DuckDB does', () => {
    expect(splitStatements("/* /* */ ' */ ; LOAD httpfs; --'")).toEqual(['LOAD httpfs']);
    expect(splitStatements('/* a /* b */ c */ SELECT 1; SELECT 2')).toEqual([
      '/* a /* b */ c */ SELECT 1',
      'SELECT 2',
    ]);
    expect(isExtensionStatement('/* x /* y */ z */ LOAD httpfs')).toBe(true);
    expect(splitStatements("/* /* */ ' */ ; LOAD httpfs; --'").some(isExtensionStatement)).toBe(
      true,
    );
  });
});

describe('display statements', () => {
  it('reads a statement as a subquery', () => {
    expect(describeStatement('SUMMARIZE t;')).toBe('DESCRIBE SELECT * FROM (SUMMARIZE t\n)');
    expect(describeStatement('SELECT 1 AS a, 2 AS a', false)).toBe(
      'DESCRIBE SELECT 1 AS a, 2 AS a\n',
    );
    expect(displayStatement('SELECT 1 -- x')).toBe(
      'SELECT COLUMNS(*)::VARCHAR FROM (SELECT 1 -- x\n)',
    );
  });
});
