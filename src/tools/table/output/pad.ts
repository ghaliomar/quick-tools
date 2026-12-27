// Padding cells to a column width, counted in code points.

import type { Align } from '../grid';

/** Length in code points, so an emoji counts as one. */
export function len(s: string): number {
  return Array.from(s).length;
}

export function pad(s: string, w: number, a: Align | undefined): string {
  const gap = w - len(s);
  if (gap <= 0) return s;
  if (a === 'r') return ' '.repeat(gap) + s;
  if (a === 'c') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + s + ' '.repeat(gap - left);
  }
  return s + ' '.repeat(gap);
}
