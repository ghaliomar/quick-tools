// Page groups for splitting: one file per page, every n pages, or ranges typed as text.
// Positions count from 0 in the order shown.

export type Groups =
  { groups: number[][]; error?: undefined } | { error: string; groups?: undefined };

/**
 * "1-3, 7, 10-" as groups of positions: [[0, 1, 2], [6], [9, ..., count - 1]]. A range may
 * leave out its start ("-4", from the first page) or its end ("5-", to the last). Commas or
 * semicolons separate the parts.
 */
export function parseRanges(spec: string, count: number): Groups {
  const parts = spec
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return { error: 'Type the page ranges, such as 1-3, 4, 5-.' };
  const groups: number[][] = [];
  for (const part of parts) {
    let first: number;
    let last: number;
    const single = /^(\d+)$/.exec(part);
    // Hyphens, and the dashes that text editors put in their place.
    const range = /^(\d*)\s*[-\u2013\u2014]\s*(\d*)$/.exec(part);
    if (single) first = last = Number(single[1]);
    else if (range && (range[1] || range[2])) {
      first = range[1] ? Number(range[1]) : 1;
      last = range[2] ? Number(range[2]) : count;
    } else return { error: `“${part}” is not a page or a range. Use forms such as 3, 1-4 or 6-.` };
    if (first < 1 || last > count || first > count) {
      const pages = count === 1 ? 'is only 1 page' : `are only ${count} pages`;
      return { error: `There ${pages}, so “${part}” does not fit.` };
    }
    if (first > last) return { error: `“${part}” runs backwards. Write it as ${last}-${first}.` };
    const group: number[] = [];
    for (let k = first; k <= last; k++) group.push(k - 1);
    groups.push(group);
  }
  return { groups };
}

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
