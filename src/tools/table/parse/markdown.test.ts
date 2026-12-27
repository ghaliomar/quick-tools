import { describe, expect, it } from 'vitest';
import { isMdSep, looksLikeMarkdown, mdBreaks, parseMarkdown, splitMdRow } from './markdown';

describe('isMdSep', () => {
  it('reads separator lines with and without outer pipes', () => {
    expect(isMdSep('| :--- | ---: | :-: |')).toBe(true);
    expect(isMdSep('---|---')).toBe(true);
    expect(isMdSep('| --- | x |')).toBe(false);
    expect(isMdSep('------')).toBe(false); // no pipe
  });

  it('stays fast on long runs of spaces', () => {
    const start = performance.now();
    expect(isMdSep('|' + ' '.repeat(100000) + 'x|')).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('splitMdRow', () => {
  it('splits cells, reads \\| as a pipe and trims', () => {
    expect(splitMdRow('| Pear \\| green | 10 |')).toEqual(['Pear | green', '10']);
    expect(splitMdRow('a | b')).toEqual(['a', 'b']);
  });

  it('keeps a trailing escaped pipe in the last cell', () => {
    expect(splitMdRow('| a | b \\|')).toEqual(['a', 'b |']);
  });
});

describe('mdBreaks', () => {
  it('turns <br> into a line break and \\<br> into the text <br>', () => {
    expect(mdBreaks('a<br>b<BR/>c<br />d')).toBe('a\nb\nc\nd');
    expect(mdBreaks('a\\<br>b')).toBe('a<br>b');
    expect(mdBreaks('a\\\\<br>b')).toBe('a\\\nb');
  });
});

describe('looksLikeMarkdown', () => {
  it('needs a line with a pipe followed by a separator line', () => {
    expect(looksLikeMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')).toBe(true);
    expect(looksLikeMarkdown('a|b\r\n-|-')).toBe(true);
    expect(looksLikeMarkdown('---|---\n| a | b |')).toBe(false);
    expect(looksLikeMarkdown('a\tb\n1\t2')).toBe(false);
  });
});

describe('parseMarkdown', () => {
  it('reads rows, alignments and the header', () => {
    const t = parseMarkdown(
      '| Item | Qty | Price | Note |\n|:-----|:---:|------:|---|\n| Apple | 3 | 1.20 | x |\n',
    );
    expect(t.rows).toEqual([
      ['Item', 'Qty', 'Price', 'Note'],
      ['Apple', '3', '1.20', 'x'],
    ]);
    expect(t.aligns).toEqual(['l', 'c', 'r', null]);
    expect(t.header).toBe(true);
  });

  it('has no header when the separator is not on the second line', () => {
    const t = parseMarkdown('| a |\n| b |\n|---|\n| c |');
    expect(t.header).toBe(false);
    expect(t.rows).toEqual([['a'], ['b'], ['c']]);
  });

  it('skips lines without a pipe', () => {
    expect(parseMarkdown('Some text\n| a |\n|---|\n\n| b |').rows).toEqual([['a'], ['b']]);
  });
});
