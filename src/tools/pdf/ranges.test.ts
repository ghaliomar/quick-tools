import { describe, expect, it } from 'vitest';
import { parseRanges, splitEvery, splitGroups } from './ranges';

describe('parseRanges', () => {
  it('reads pages, ranges and open ends', () => {
    expect(parseRanges('1-3, 5; 7-', 8)).toEqual({ groups: [[0, 1, 2], [4], [6, 7]] });
    expect(parseRanges('-2', 5)).toEqual({ groups: [[0, 1]] });
    expect(parseRanges('2 \u2013 3', 5)).toEqual({ groups: [[1, 2]] });
  });
  it('explains what is wrong', () => {
    expect(parseRanges(' , ', 3).error).toBe('Type the page ranges, such as 1-3, 4, 5-.');
    expect(parseRanges('a', 3).error).toBe(
      '“a” is not a page or a range. Use forms such as 3, 1-4 or 6-.',
    );
    expect(parseRanges('2-9', 3).error).toBe('There are only 3 pages, so “2-9” does not fit.');
    expect(parseRanges('2', 1).error).toBe('There is only 1 page, so “2” does not fit.');
    expect(parseRanges('3-1', 3).error).toBe('“3-1” runs backwards. Write it as 1-3.');
    expect(parseRanges('0', 3).error).toContain('does not fit');
  });
});

describe('splitEvery and splitGroups', () => {
  it('groups pages', () => {
    expect(splitEvery(2, 5)).toEqual([[0, 1], [2, 3], [4]]);
    expect(splitGroups('each', 3, null, '')).toEqual({ groups: [[0], [1], [2]] });
    expect(splitGroups('every', 3, 3, '')).toEqual({ groups: [[0, 1, 2]] });
    expect(splitGroups('ranges', 3, null, '2-')).toEqual({ groups: [[1, 2]] });
    expect(splitGroups('every', 0, null, '')).toEqual({ groups: [] });
  });
  it('needs a page count for every few pages', () => {
    expect(splitGroups('every', 3, null, '').error).toBe('Enter how many pages go in each file.');
    expect(splitGroups('every', 3, 0, '').error).toBeDefined();
  });
});
