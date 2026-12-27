// The summary line above the result and the note below it.
import type { Model } from './compare';
import type { LineEndings } from './text';

export type Summary =
  | { kind: 'identical' }
  /** Same lines; the texts differ only in what `differences` lists. */
  | { kind: 'only'; differences: string[] }
  /** Every difference is in what the ignore options leave out. */
  | { kind: 'ignored' }
  | { kind: 'changes'; changes: number; removed: number; added: number };

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "a", "a and b", "a, b and c". */
export function joinList(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

const ENDINGS: Record<Exclude<LineEndings, 'none'>, string> = {
  CRLF: 'CRLF (Windows)',
  LF: 'LF (Mac, Linux)',
  CR: 'CR (classic Mac)',
  mixed: 'a mix',
};

/** Differences that do not show line by line: line endings, a byte order mark, the final line break. */
export function otherDifferences(m: Model): string[] {
  const out: string[] = [];
  if (m.endingsA !== m.endingsB && m.endingsA !== 'none' && m.endingsB !== 'none') {
    out.push(
      `line endings (the original uses ${ENDINGS[m.endingsA]}, the changed text ${ENDINGS[m.endingsB]})`,
    );
  }
  if (m.bomA !== m.bomB) {
    out.push(
      `a byte order mark at the start (only ${m.bomA ? 'the original' : 'the changed text'} has one)`,
    );
  }
  if (m.eolA !== m.eolB && m.aCount && m.bCount) {
    out.push(
      `the line break at the end (only ${m.eolA ? 'the original' : 'the changed text'} has one)`,
    );
  }
  return out;
}

/** The summary and the note for a comparison. */
export function describe(m: Model): { summary: Summary; note: string } {
  const st = m.stats;
  let extras = otherDifferences(m);
  const notes: string[] = [];
  if (st.ignored) notes.push(`${plural(st.ignored, 'change', 'changes')} in blank lines ignored.`);
  if (st.inlineSkipped) {
    notes.push(
      `Changes within ${plural(st.inlineSkipped, 'line', 'lines')} are not highlighted, because ` +
        `the lines are too long or there are too many to highlight quickly. ` +
        `${st.inlineSkipped === 1 ? 'That line is' : 'Those lines are'} marked as a whole.`,
    );
  }
  let summary: Summary;
  if (!st.changes) {
    // Same text, different bytes, and nothing listed: both texts mix line endings, differently.
    if (!m.identical && m.sameText && !extras.length) {
      extras = ['line endings (both texts mix styles, in different places)'];
    }
    if (m.identical) summary = { kind: 'identical' };
    else if (m.sameText || m.sameButFinalBreak) summary = { kind: 'only', differences: extras };
    else {
      summary = { kind: 'ignored' };
      if (extras.length) notes.unshift(`They also differ in ${joinList(extras)}.`);
    }
  } else {
    if (extras.length) notes.unshift(`They also differ in ${joinList(extras)}.`);
    summary = { kind: 'changes', changes: st.changes, removed: st.removed, added: st.added };
  }
  return { summary, note: notes.join(' ') };
}

/** The summary as plain text, as the page shows it. */
export function summaryText(s: Summary): string {
  switch (s.kind) {
    case 'identical':
      return 'The texts are identical.';
    case 'only':
      return `The texts differ only in ${joinList(s.differences)}.`;
    case 'ignored':
      return 'No differences with the current ignore options.';
    case 'changes':
      return (
        `${plural(s.changes, 'change', 'changes')}: \u2212${s.removed} +${s.added} ` +
        (s.removed + s.added === 1 ? 'line' : 'lines')
      );
  }
}
