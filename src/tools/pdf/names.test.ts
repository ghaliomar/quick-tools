import { describe, expect, it } from 'vitest';
import { defaultName, groupName, outputBase, pageLabel, pageTitle, uniqueName } from './names';

const page = (name: string, sourceCount: number, rotation = 0) => ({ name, sourceCount, rotation });

describe('file names', () => {
  it('defaults to the file name, "-edited", "combined" or "document"', () => {
    expect(defaultName([])).toBe('document');
    expect(defaultName([page('a.pdf', 2), page('a.pdf', 2)])).toBe('a');
    expect(defaultName([page('a.pdf', 2)])).toBe('a-edited');
    expect(defaultName([page('a.pdf', 1, 90)])).toBe('a-edited');
    expect(defaultName([page('a.pdf', 1), page('b.png', 1)])).toBe('combined');
  });
  it('cleans typed names', () => {
    expect(outputBase('  report.PDF ', 'x')).toBe('report');
    expect(outputBase('a/b:c', 'x')).toBe('a-b-c');
    expect(outputBase('', 'combined')).toBe('combined');
    expect(outputBase('', '')).toBe('document');
  });
  it('names split files', () => {
    expect(groupName('x', [2])).toBe('x-p3.pdf');
    expect(groupName('x', [1, 2, 3])).toBe('x-p2-4.pdf');
    expect(groupName('x', [0, 2])).toBe('x-part.pdf');
    const seen = new Set<string>();
    expect(['a.pdf', 'a.pdf', 'a.pdf'].map((n) => uniqueName(n, seen))).toEqual([
      'a.pdf',
      'a (2).pdf',
      'a (3).pdf',
    ]);
  });
  it('labels pages', () => {
    expect(pageLabel('a.pdf', 'pdf', 0)).toBe('a.pdf · p. 1');
    expect(pageLabel('i.png', 'image', 0)).toBe('i.png');
    expect(pageTitle('i.png', 270)).toBe('i.png · rotated 270°');
    expect(pageTitle('i.png', 0)).toBe('i.png');
  });
});
