import { describe, expect, it } from 'vitest';
import { duckdbError, isParserError, queryErrorText, NO_EXTENSIONS, NO_NETWORK } from './errors';
import { DEFAULT_SAVED, parseSaved } from './state';

describe('parseSaved', () => {
  it('keeps known values', () => {
    expect(parseSaved({ tab: 'convert', sql: 'SELECT 1', from: 'toml', to: 'json' })).toEqual({
      tab: 'convert',
      sql: 'SELECT 1',
      from: 'toml',
      to: 'json',
    });
  });

  it('falls back for anything else', () => {
    expect(parseSaved(null)).toBeUndefined();
    expect(parseSaved({ tab: 'x', sql: 3, from: 'xml', to: 'csv', rows: [1] })).toEqual(
      DEFAULT_SAVED,
    );
  });
});

describe('queryErrorText', () => {
  it('adds a line for network paths', () => {
    expect(
      queryErrorText(
        new Error("Invalid Error: NetworkError: Failed to load 'https://example.org/x.csv'."),
        "SELECT * FROM 'https://example.org/x.csv'",
      ),
    ).toBe(
      `Invalid Error: NetworkError: Failed to load 'https://example.org/x.csv'.\n\n${NO_NETWORK}`,
    );
  });

  it('adds a line for extensions, once', () => {
    expect(queryErrorText(new Error(NO_EXTENSIONS), 'LOAD httpfs')).toBe(NO_EXTENSIONS);
    expect(
      queryErrorText(
        new Error(
          'Catalog Error: Scalar Function with name st_point is not in the catalog, but it exists in the spatial extension.',
        ),
      ),
    ).toMatch(new RegExp(`\n\n${NO_EXTENSIONS}$`));
  });

  it('mentions the memory limit', () => {
    expect(queryErrorText(new Error('Out of Memory Error: failed to allocate'))).toBe(
      'Out of Memory Error: failed to allocate\n\nDuckDB is limited to 2 GB of memory on this page.',
    );
  });

  it('leaves other errors as they are', () => {
    expect(queryErrorText(new Error('Error: Parser Error: syntax error'))).toBe(
      'Parser Error: syntax error',
    );
  });
});

describe('duckdbError', () => {
  it('unwraps the JSON errors DuckDB-Wasm sends from the browser worker', () => {
    const json = new Error(
      JSON.stringify({
        exception_type: 'Parser',
        exception_message: 'syntax error at or near "DESCRIBE"',
        position: '6',
      }),
    );
    expect(duckdbError(json)).toEqual({
      type: 'Parser',
      text: 'Parser Error: syntax error at or near "DESCRIBE"',
    });
    expect(isParserError(json)).toBe(true);
    expect(queryErrorText(json)).toBe('Parser Error: syntax error at or near "DESCRIBE"');
  });

  it('reads the type from plain text', () => {
    expect(isParserError(new Error('Parser Error: syntax error at or near ")"'))).toBe(true);
    expect(isParserError(new Error('Binder Error: no column x'))).toBe(false);
    expect(duckdbError('{not json').text).toBe('{not json');
  });
});
