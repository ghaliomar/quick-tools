import { describe, expect, it } from 'vitest';
import { baseName, cleanName, isKeyword, nameProblem, tableName, uniqueName } from './names';

describe('tableName', () => {
  it('turns spaces and punctuation into underscores', () => {
    expect(tableName('sales 2024.csv', [])).toBe('sales_2024');
    expect(tableName('Q3 - Report (final).xlsx', [])).toBe('q3_report_final');
    expect(tableName('dir/sub/data.parquet', [])).toBe('data');
  });

  it('puts t_ before a leading digit', () => {
    expect(tableName('2024 sales.csv', [])).toBe('t_2024_sales');
  });

  it('adds _table to SQL keywords', () => {
    expect(tableName('order.csv', [])).toBe('order_table');
    expect(tableName('SELECT.json', [])).toBe('select_table');
    expect(tableName('join.csv', [])).toBe('join_table');
    expect(tableName('orders.csv', [])).toBe('orders');
  });

  it('drops accents and falls back to "data"', () => {
    expect(tableName('café.csv', [])).toBe('cafe');
    expect(tableName('東京.csv', [])).toBe('data');
    expect(tableName('table.csv', [])).toBe('table_table');
    expect(tableName('.csv', [])).toBe('csv');
  });

  it('numbers duplicates, ignoring case', () => {
    expect(tableName('sales.csv', ['sales'])).toBe('sales_2');
    expect(tableName('Sales.csv', ['SALES', 'sales_2'])).toBe('sales_3');
    expect(uniqueName('a', [])).toBe('a');
  });

  it('names sheets after the file and the sheet', () => {
    expect(tableName('book.xlsx', [], 'People')).toBe('book_people');
    expect(tableName('book.xlsx', ['book_people'], 'People')).toBe('book_people_2');
  });
});

describe('helpers', () => {
  it('splits off the extension', () => {
    expect(baseName('a.b.csv')).toBe('a.b');
    expect(baseName('.hidden')).toBe('.hidden');
    expect(baseName('noext')).toBe('noext');
  });

  it('knows keywords', () => {
    expect(isKeyword('Where')).toBe(true);
    expect(isKeyword('people')).toBe(false);
    expect(cleanName('__x__')).toBe('x');
  });
});

describe('nameProblem', () => {
  const taken = ['people', 'orders'];
  it('accepts plain identifiers, and the current name in another case', () => {
    expect(nameProblem('customers', 'people', taken)).toBeNull();
    expect(nameProblem('People', 'people', taken)).toBeNull();
  });

  it('refuses empty, odd, keyword and taken names', () => {
    expect(nameProblem('', 'people', taken)).toBe('Enter a name.');
    expect(nameProblem('my table', 'people', taken)).toMatch(/letters, digits/);
    expect(nameProblem('1st', 'people', taken)).toMatch(/letters, digits/);
    expect(nameProblem('select', 'people', taken)).toMatch(/keyword/);
    expect(nameProblem('ORDERS', 'people', taken)).toBe('Another table has this name.');
  });
});
