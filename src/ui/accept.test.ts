import { describe, expect, it } from 'vitest';
import { matchesAccept, splitByAccept } from './accept';

const file = (name: string, type = '') => ({ name, type });

describe('matchesAccept', () => {
  it('accepts every file when the list is empty', () => {
    expect(matchesAccept(file('a.bin'), [])).toBe(true);
  });

  it('matches extensions regardless of case', () => {
    expect(matchesAccept(file('Scan.PDF'), ['.pdf'])).toBe(true);
    expect(matchesAccept(file('scan.pdf.txt'), ['.pdf'])).toBe(false);
    expect(matchesAccept(file('archive.tar.gz'), ['.gz'])).toBe(true);
  });

  it('matches exact MIME types', () => {
    expect(matchesAccept(file('x', 'application/pdf'), ['application/pdf'])).toBe(true);
    expect(matchesAccept(file('x', 'application/json'), ['application/pdf'])).toBe(false);
  });

  it('matches MIME type wildcards', () => {
    expect(matchesAccept(file('x', 'image/heic'), ['image/*'])).toBe(true);
    expect(matchesAccept(file('x', 'imagex/png'), ['image/*'])).toBe(false);
    expect(matchesAccept(file('x', ''), ['image/*'])).toBe(false);
  });

  it('matches when any entry matches', () => {
    expect(matchesAccept(file('data.csv', ''), ['text/*', '.csv'])).toBe(true);
  });
});

describe('splitByAccept', () => {
  it('keeps the order of the files', () => {
    const files = [file('a.txt', 'text/plain'), file('b.png', 'image/png'), file('c.csv')];
    const { accepted, rejected } = splitByAccept(files, ['text/*', '.csv']);
    expect(accepted.map((f) => f.name)).toEqual(['a.txt', 'c.csv']);
    expect(rejected.map((f) => f.name)).toEqual(['b.png']);
  });
});
