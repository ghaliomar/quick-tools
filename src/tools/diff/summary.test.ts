import { describe as group, expect, it } from 'vitest';
import { compare, type CompareOptions, type Model } from './compare';
import { describe, joinList, summaryText } from './summary';

const options: CompareOptions = {
  ignoreWhitespace: false,
  ignoreCase: false,
  ignoreBlankLines: false,
  inline: 'words',
};

function model(a: string, b: string, o: Partial<CompareOptions> = {}): Model {
  const m = compare(a, b, { ...options, ...o });
  if ('timedOut' in m) throw new Error('timed out');
  return m;
}

group('summary', () => {
  it('joins lists', () => {
    expect(joinList([])).toBe('');
    expect(joinList(['a'])).toBe('a');
    expect(joinList(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('counts changed lines', () => {
    const { summary, note } = describe(model('a\nb\n', 'a\nc\nd\n'));
    expect(summaryText(summary)).toBe('1 change: \u22121 +2 lines');
    expect(note).toBe('');
    expect(summaryText(describe(model('', 'a\n')).summary)).toBe('1 change: \u22120 +1 line');
  });

  it('says when the texts are identical', () => {
    expect(describe(model('a\n', 'a\n')).summary).toEqual({ kind: 'identical' });
  });

  it('lists differences that do not show line by line', () => {
    expect(summaryText(describe(model('a\r\nb\r\n', 'a\r\nb')).summary)).toBe(
      'The texts differ only in the line break at the end (only the original has one).',
    );
    expect(summaryText(describe(model('a\r\nb\n', 'a\nb\r\n')).summary)).toBe(
      'The texts differ only in line endings (both texts mix styles, in different places).',
    );
  });

  it('notes ignored changes and other differences', () => {
    const blank = describe(model('a\n\nb\n', 'a\nb\n', { ignoreBlankLines: true }));
    expect(blank.summary).toEqual({ kind: 'ignored' });
    expect(blank.note).toBe('1 change in blank lines ignored.');
    const ws = describe(model('a b\r\n', 'ab\n', { ignoreWhitespace: true }));
    expect(ws.note).toBe(
      'They also differ in line endings (the original uses CRLF (Windows), the changed text LF (Mac, Linux)).',
    );
  });

  it('notes lines marked as a whole', () => {
    let t = 0;
    const m = compare('a b\n', 'a c\n', options, () => (t += 10_000));
    if ('timedOut' in m) throw new Error('timed out');
    expect(describe(m).note).toMatch(/^Changes within 1 line are not highlighted/);
  });
});
