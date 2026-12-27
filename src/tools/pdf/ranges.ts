// Page groups for splitting: one file per page, every n pages, or ranges typed as text.
// Positions count from 0 in the order shown. Range parsing is in src/shared/ranges.ts.

import { parseRanges, type Groups } from '../../shared/ranges';

export { parseRanges, type Groups };

/** Groups of `n` consecutive positions; the last may be shorter. */
export function splitEvery(n: number, count: number): number[][] {
  const groups: number[][] = [];
  for (let i = 0; i < count; i += n) {
    const group: number[] = [];
    for (let k = i; k < Math.min(i + n, count); k++) group.push(k);
    groups.push(group);
  }
  return groups;
}

export type SplitMode = 'each' | 'every' | 'ranges';

/** The groups a split makes from `count` pages, or the reason it cannot be done. */
export function splitGroups(
  mode: SplitMode,
  count: number,
  every: number | null,
  ranges: string,
): Groups {
  if (!count) return { groups: [] };
  if (mode === 'each') return { groups: splitEvery(1, count) };
  if (mode === 'every') {
    if (every === null || !(every >= 1) || !Number.isInteger(every))
      return { error: 'Enter how many pages go in each file.' };
    return { groups: splitEvery(every, count) };
  }
  return parseRanges(ranges, count);
}
