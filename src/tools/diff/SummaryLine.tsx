import { plural, summaryText, type Summary } from './summary';

export type SummaryStatus =
  | { kind: 'idle' }
  | { kind: 'cancelled' }
  | { kind: 'timedOut' }
  | { kind: 'failed'; message: string };

export interface SummaryLineProps {
  status: SummaryStatus;
  summary: Summary | null;
  hasText: boolean;
}

/** The line above the result: counts of changed lines, how the texts compare, or why there is no result. */
export function SummaryLine({ status, summary, hasText }: SummaryLineProps) {
  switch (status.kind) {
    case 'cancelled':
      return <>Comparison cancelled. Edit either text to compare again.</>;
    case 'timedOut':
      return <>These texts are too different to compare quickly in this browser.</>;
    case 'failed':
      return <>Comparison failed: {status.message}</>;
  }
  if (!summary || !hasText) return null;
  if (summary.kind === 'ignored') {
    return (
      <>
        No differences <span class="ui-muted">with the current ignore options.</span>
      </>
    );
  }
  if (summary.kind !== 'changes') return <>{summaryText(summary)}</>;
  return (
    <>
      {plural(summary.changes, 'change', 'changes')}:{' '}
      <span class="diff-count-del">{'\u2212' + summary.removed}</span>{' '}
      <span class="diff-count-add">{'+' + summary.added}</span>{' '}
      <span class="ui-muted">{summary.removed + summary.added === 1 ? 'line' : 'lines'}</span>
    </>
  );
}
