import { describe, expect, it } from 'vitest';
import { fileKind } from './files';

const file = (name: string, type = '') => ({ name, type });

describe('fileKind', () => {
  it('reads the kind from the extension', () => {
    expect(fileKind(file('a.csv'))).toBe('csv');
    expect(fileKind(file('a.TSV'))).toBe('csv');
    expect(fileKind(file('a.txt'))).toBe('csv');
    expect(fileKind(file('a.json'))).toBe('json');
    expect(fileKind(file('a.ndjson'))).toBe('ndjson');
    expect(fileKind(file('a.jsonl'))).toBe('ndjson');
    expect(fileKind(file('a.parquet'))).toBe('parquet');
    expect(fileKind(file('a.xlsx'))).toBe('xlsx');
  });

  it('falls back to the MIME type', () => {
    expect(fileKind(file('export', 'text/csv'))).toBe('csv');
    expect(fileKind(file('data', 'application/json'))).toBe('json');
  });

  it('refuses old spreadsheet formats and other files with a message', () => {
    expect(fileKind(file('old.xls'))).toEqual({
      refused: 'old.xls: .xls files can’t be read here. Save it as .xlsx or CSV.',
    });
    expect(fileKind(file('sheet.ods'))).toHaveProperty('refused');
    expect(fileKind(file('photo.png', 'image/png'))).toEqual({
      refused: 'photo.png: not a CSV, TSV, JSON, NDJSON, Parquet or Excel (.xlsx) file.',
    });
  });
});
