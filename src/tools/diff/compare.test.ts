import { describe, expect, it } from 'vitest';
import {
  compare,
  inlinePieces,
  INLINE_BUDGET_MS,
  makePatch,
  MAX_INLINE_CHARS,
  type CompareOptions,
  type Model,
} from './compare';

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

describe('compare', () => {
  it('splits texts into unchanged blocks and changes', () => {
    const m = model('a\nb\nc\n', 'a\nB\nc\nd\n');
    expect(m.blocks.map((b) => b.type)).toEqual(['eq', 'chg', 'eq', 'chg']);
    expect(m.stats).toMatchObject({ changes: 2, removed: 1, added: 2 });
  });

  it('pairs changed lines and highlights the changed words', () => {
    const m = model('price = 10\n', 'price = 12\n');
    const block = m.blocks[0];
    expect(block?.type === 'chg' && block.pairs).toEqual([
      {
        a: [
          ['price = ', false],
          ['10', true],
        ],
        b: [
          ['price = ', false],
          ['12', true],
        ],
      },
    ]);
  });

  it('ignores whitespace and case when asked', () => {
    expect(model('a  b\n', 'ab\n', { ignoreWhitespace: true }).stats.changes).toBe(0);
    expect(model('ABC\n', 'abc\n', { ignoreCase: true }).stats.changes).toBe(0);
    expect(model('ABC\n', 'abc\n').stats.changes).toBe(1);
  });

  it('counts changes in blank lines apart when they are ignored', () => {
    const m = model('a\n\nb\n', 'a\nb\n\n', { ignoreBlankLines: true });
    expect(m.stats).toMatchObject({ changes: 0, ignored: 2 });
  });

  it('reports line endings, byte order marks and final line breaks', () => {
    const m = model('\ufeffa\r\nb\r\n', 'a\nb');
    expect(m).toMatchObject({
      identical: false,
      sameText: false,
      sameButFinalBreak: true,
      endingsA: 'CRLF',
      endingsB: 'LF',
      bomA: true,
      bomB: false,
      eolA: true,
      eolB: false,
    });
  });

  it('gives up when the line diff runs out of time', () => {
    const a = Array.from({ length: 3000 }, (_, i) => `${i % 50}`).join('\n');
    const b = Array.from({ length: 3000 }, (_, i) => `${(i * 7) % 50}`).join('\n');
    expect(compare(a, b, { ...options, timeout: 0 })).toEqual({ timedOut: true });
  });
});

describe('inlinePieces', () => {
  it('marks whole lines when they have little in common', () => {
    expect(inlinePieces('abc def', 'xyz uvw', options, Infinity)).toBeNull();
  });

  it('marks nothing within lines in whole-line mode', () => {
    expect(inlinePieces('a b', 'a c', { ...options, inline: 'none' }, Infinity)).toBeNull();
  });

  it('works by character', () => {
    expect(inlinePieces('color', 'colour', { ...options, inline: 'chars' }, Infinity)).toEqual({
      a: [['color', false]],
      b: [
        ['colo', false],
        ['u', true],
        ['r', false],
      ],
    });
  });

  it('keeps each side’s own capitalization when ignoring case', () => {
    const pair = inlinePieces(
      'Hello World',
      'hello world!',
      { ...options, ignoreCase: true },
      Infinity,
    );
    expect(pair).toEqual({
      a: [['Hello World', false]],
      b: [
        ['hello world', false],
        ['!', true],
      ],
    });
  });

  it('skips long lines and lines past the time budget', () => {
    const long = 'x'.repeat(MAX_INLINE_CHARS.chars);
    expect(inlinePieces(long, long + 'y', { ...options, inline: 'chars' }, Infinity)).toBe(
      'skipped',
    );
    expect(inlinePieces('a b', 'a c', options, 100, () => 100)).toBe('skipped');
  });

  it('counts skipped lines', () => {
    let t = 0;
    const now = () => (t += INLINE_BUDGET_MS);
    const m = compare('a b\nc d\n', 'a x\nc y\n', options, now);
    expect('stats' in m && m.stats.inlineSkipped).toBe(2);
  });
});

describe('makePatch', () => {
  it('writes a unified diff of the exact texts', () => {
    expect(makePatch('a\r\nb\r\n', 'a\r\nc\r\n', 'x.txt', 'y.txt')).toBe(
      '--- x.txt\n+++ y.txt\n@@ -1,2 +1,2 @@\n a\r\n-b\r\n+c\r\n',
    );
  });
});
