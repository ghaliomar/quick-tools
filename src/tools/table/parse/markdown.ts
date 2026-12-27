// Markdown (GitHub style) tables.

import type { Align } from '../grid';

/**
 * A separator line such as `| :--- | ---: |`: cells of dashes with optional colons. Checked cell
 * by cell; one regular expression for the whole line backtracks badly on long runs of spaces.
 */
export function isMdSep(line: string): boolean {
  if (!line.includes('|')) return false;
  let s = line.trim();
  if (s[0] === '|') s = s.slice(1);
  if (s[s.length - 1] === '|') s = s.slice(0, -1);
  return s.split('|').every((c) => /^:?-+:?$/.test(c.trim()));
}

/**
 * `<br>` in a cell is a line break. After an odd number of backslashes it is the text `<br>`
 * (as Markdown reads `\<`), and each pair of backslashes before it is one backslash.
 */
export function mdBreaks(c: string): string {
  const re = /<br\s*\/?>/gi;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(c))) {
    let k = m.index;
    while (k > last && c[k - 1] === '\\') k--;
    const n = m.index - k;
    out += c.slice(last, k) + '\\'.repeat(n >> 1) + (n % 2 ? m[0] : '\n');
    last = m.index + m[0].length;
  }
  return out + c.slice(last);
}

/** The cells of a row line; `\|` is a pipe in a cell. */
export function splitMdRow(line: string): string[] {
  let s = line.trim();
  if (s[0] === '|') s = s.slice(1);
  if (s.length && s[s.length - 1] === '|' && s[s.length - 2] !== '\\') s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (s[i] === '|') {
      cells.push(cur);
      cur = '';
      continue;
    }
    cur += s[i];
  }
  cells.push(cur);
  return cells.map((c) => mdBreaks(c.trim()));
}

/** True when a line with a pipe is followed by a separator line. */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    if (isMdSep(lines[i] ?? '') && lines[i - 1]?.includes('|')) return true;
  }
  return false;
}

export interface MarkdownTable {
  rows: string[][];
  /** From the separator's colons; null where a column has none. */
  aligns: (Align | null)[];
  /** The separator came right after the first row. */
  header: boolean;
}

/** Lines with a pipe are rows; the first separator line sets the alignments. */
export function parseMarkdown(text: string): MarkdownTable {
  const lines = text.split(/\r?\n/).filter((l) => l.includes('|'));
  const rows: string[][] = [];
  let aligns: (Align | null)[] | null = null;
  let sepAt = -1;
  for (const l of lines) {
    if (sepAt === -1 && rows.length && isMdSep(l)) {
      sepAt = rows.length;
      aligns = splitMdRow(l).map((c) => {
        const left = c[0] === ':';
        const right = c[c.length - 1] === ':';
        return left && right ? 'c' : right ? 'r' : left ? 'l' : null;
      });
      continue;
    }
    rows.push(splitMdRow(l));
  }
  return { rows, aligns: aligns ?? [], header: sepAt === 1 };
}
