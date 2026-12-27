// The rows of the result table, for the side-by-side and unified views, with long unchanged
// stretches folded away.
import type { Model, Pair, Pieces } from './compare';

export type View = 'sbs' | 'uni';

/** A line of the model before folding: indexes from 0, -1 where a side has no line. */
interface LineRow {
  kind: 'eq' | 'chg' | 'ign';
  a: number;
  b: number;
  pair: Pair | null;
  /** In the unified view, the text the row shows a line of. */
  side?: 'a' | 'b';
  /** First row of a change, a stop for Previous and Next. */
  anchor?: boolean;
}

interface FoldRow {
  kind: 'fold';
  hidden: number;
  /** Stays the same while the comparison and view do, so an expanded fold stays open. */
  id: string;
}

/** One side of a side-by-side row: line number (from 1), text, and pieces when part of it changed. */
export interface LineCell {
  line: number;
  text: string;
  pieces?: Pieces;
}

/**
 * A row of the side-by-side view. `eq`: unchanged; `chg`: changed, with null on the side that
 * has no line; `ign`: a change in blank lines that the options ignore; `fold`: hidden unchanged
 * lines. `change` numbers the first row of each change from 0.
 */
export type SideBySideRow =
  { kind: 'eq' | 'chg' | 'ign'; a: LineCell | null; b: LineCell | null; change?: number } | FoldRow;

/** A row of the unified view: a line of the original (`del`), the changed text (`add`), both (`eq`), or ignored (`ign`). */
export type UnifiedRow =
  | {
      kind: 'eq' | 'del' | 'add' | 'ign';
      a: number | null;
      b: number | null;
      text: string;
      pieces?: Pieces;
      change?: number;
    }
  | FoldRow;

/** No rows when nothing counts as changed; the summary says how the texts compare. */
function lineRows(model: Model, view: View): LineRow[] {
  const rows: LineRow[] = [];
  if (model.stats.changes === 0) return rows;
  for (const bl of model.blocks) {
    if (bl.type === 'eq') {
      for (let k = 0; k < bl.len; k++)
        rows.push({ kind: 'eq', a: bl.a + k, b: bl.b + k, pair: null });
      continue;
    }
    const kind = bl.ignored ? 'ign' : 'chg';
    const first = rows.length;
    const pair = (i: number) => bl.pairs[i] ?? null;
    if (view === 'sbs') {
      for (let i = 0; i < Math.max(bl.aLen, bl.bLen); i++) {
        rows.push({
          kind,
          a: i < bl.aLen ? bl.a + i : -1,
          b: i < bl.bLen ? bl.b + i : -1,
          pair: pair(i),
        });
      }
    } else {
      for (let i = 0; i < bl.aLen; i++)
        rows.push({ kind, a: bl.a + i, b: -1, pair: pair(i), side: 'a' });
      for (let i = 0; i < bl.bLen; i++)
        rows.push({ kind, a: -1, b: bl.b + i, pair: pair(i), side: 'b' });
    }
    const head = rows[first];
    if (!bl.ignored && head) head.anchor = true;
  }
  return rows;
}

/**
 * Replaces each long stretch of unchanged (or ignored) rows with a fold, keeping `context` rows
 * next to each change. A stretch at the start or end keeps none on its outer side. A single
 * hidden row is shown instead of a fold. Folds whose id is in `expanded` stay open.
 */
function foldRows(
  rows: readonly LineRow[],
  context: number,
  expanded: ReadonlySet<string>,
): (LineRow | FoldRow)[] {
  if (context === Infinity) return [...rows];
  const out: (LineRow | FoldRow)[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i]?.kind === 'chg') {
      out.push(rows[i++] as LineRow);
      continue;
    }
    let j = i;
    while (j < rows.length && rows[j]?.kind !== 'chg') j++;
    const keepHead = i === 0 ? 0 : context;
    const keepTail = j === rows.length ? 0 : context;
    const hidden = j - i - keepHead - keepTail;
    const id = 'f' + i;
    if (hidden > 1 && !expanded.has(id)) {
      out.push(...rows.slice(i, i + keepHead));
      out.push({ kind: 'fold', hidden, id });
      out.push(...rows.slice(j - keepTail, j));
    } else {
      out.push(...rows.slice(i, j));
    }
    i = j;
  }
  return out;
}

/** Pieces worth showing: only when part of the line is highlighted. */
function highlighted(pieces: Pieces | undefined): { pieces?: Pieces } {
  return pieces?.some(([, hl]) => hl) ? { pieces } : {};
}

function numberChanges<T extends { kind: string; change?: number }>(
  rows: (LineRow | FoldRow)[],
  toRow: (r: LineRow) => T,
): (T | FoldRow)[] {
  let n = 0;
  return rows.map((r) => {
    if (r.kind === 'fold') return r;
    const row = toRow(r);
    if (r.anchor) row.change = n++;
    return row;
  });
}

export interface RowInput {
  model: Model;
  linesA: readonly string[];
  linesB: readonly string[];
  /** Unchanged lines kept around each change; Infinity shows every line. */
  context: number;
  expanded: ReadonlySet<string>;
}

export function sideBySideRows({
  model,
  linesA,
  linesB,
  context,
  expanded,
}: RowInput): SideBySideRow[] {
  const rows = foldRows(lineRows(model, 'sbs'), context, expanded);
  return numberChanges(rows, (r): SideBySideRow & { kind: 'eq' | 'chg' | 'ign' } => {
    const marked = r.kind === 'chg' && r.pair;
    const cell = (index: number, lines: readonly string[], pieces?: Pieces): LineCell | null =>
      index < 0
        ? null
        : {
            line: index + 1,
            text: lines[index] ?? '',
            ...highlighted(marked ? pieces : undefined),
          };
    return { kind: r.kind, a: cell(r.a, linesA, r.pair?.a), b: cell(r.b, linesB, r.pair?.b) };
  });
}

export function unifiedRows({ model, linesA, linesB, context, expanded }: RowInput): UnifiedRow[] {
  const rows = foldRows(lineRows(model, 'uni'), context, expanded);
  return numberChanges(rows, (r): UnifiedRow & { kind: 'eq' | 'del' | 'add' | 'ign' } => {
    const a = r.a >= 0 ? r.a + 1 : null;
    const b = r.b >= 0 ? r.b + 1 : null;
    if (r.kind === 'eq') return { kind: 'eq', a, b, text: linesA[r.a] ?? '' };
    if (r.kind === 'ign') {
      return { kind: 'ign', a, b, text: (r.a >= 0 ? linesA[r.a] : linesB[r.b]) ?? '' };
    }
    if (r.side === 'a') {
      return { kind: 'del', a, b, text: linesA[r.a] ?? '', ...highlighted(r.pair?.a) };
    }
    return { kind: 'add', a, b, text: linesB[r.b] ?? '', ...highlighted(r.pair?.b) };
  });
}
