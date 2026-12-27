import { describe, expect, it } from 'vitest';
import { compare, type CompareOptions } from './compare';
import { sideBySideRows, unifiedRows, type RowInput } from './rows';
import { splitLines } from './text';

const options: CompareOptions = {
  ignoreWhitespace: false,
  ignoreCase: false,
  ignoreBlankLines: false,
  inline: 'words',
};

function input(a: string, b: string, context = 3, expanded = new Set<string>()): RowInput {
  const model = compare(a, b, options);
  if ('timedOut' in model) throw new Error('timed out');
  return { model, linesA: splitLines(a).lines, linesB: splitLines(b).lines, context, expanded };
}

const lines = (n: number, change?: number) =>
  Array.from({ length: n }, (_, i) => (i + 1 === change ? 'changed' : `line ${i + 1}`)).join('\n') +
  '\n';

describe('rows', () => {
  it('put a changed pair side by side, with a gap where a side has no line', () => {
    const rows = sideBySideRows(input('a\nb\n', 'a\nB\nc\n'));
    expect(rows).toEqual([
      { kind: 'eq', a: { line: 1, text: 'a' }, b: { line: 1, text: 'a' } },
      { kind: 'chg', a: { line: 2, text: 'b' }, b: { line: 2, text: 'B' }, change: 0 },
      { kind: 'chg', a: null, b: { line: 3, text: 'c' } },
    ]);
  });

  it('list removed lines before added ones in the unified view', () => {
    const rows = unifiedRows(input('a\nb\n', 'a\nB\n'));
    expect(rows.map((r) => r.kind)).toEqual(['eq', 'del', 'add']);
    expect(rows[1]).toMatchObject({ a: 2, b: null, change: 0 });
    expect(rows[2]).toMatchObject({ a: null, b: 2 });
  });

  it('fold long unchanged stretches, keeping context next to changes', () => {
    const rows = sideBySideRows(input(lines(30), lines(30, 15)));
    expect(rows.map((r) => (r.kind === 'fold' ? `fold ${r.hidden}` : r.kind))).toEqual([
      'fold 11',
      'eq',
      'eq',
      'eq',
      'chg',
      'eq',
      'eq',
      'eq',
      'fold 12',
    ]);
  });

  it('show a single hidden line instead of a fold', () => {
    const rows = sideBySideRows(input(lines(5), lines(5, 5)));
    expect(rows.some((r) => r.kind === 'fold')).toBe(false);
  });

  it('keep expanded folds open', () => {
    const first = sideBySideRows(input(lines(30), lines(30, 15)))[0];
    if (first?.kind !== 'fold') throw new Error('no fold');
    const rows = sideBySideRows(input(lines(30), lines(30, 15), 3, new Set([first.id])));
    expect(rows[0]?.kind).toBe('eq');
    expect(rows.filter((r) => r.kind === 'fold')).toHaveLength(1);
  });

  it('show every line with unlimited context', () => {
    expect(sideBySideRows(input(lines(30), lines(30, 15), Infinity))).toHaveLength(30);
  });

  it('are empty when nothing changed', () => {
    expect(sideBySideRows(input('a\n', 'a'))).toEqual([]);
  });
});
