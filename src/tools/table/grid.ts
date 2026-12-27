// The table model shared by the parsers and serializers, and laying out cells with row and
// column spans on a grid.

export type Align = 'l' | 'c' | 'r';

/**
 * A merged cell: the anchor at row `r`, column `c` holds the text and covers `rs` rows and `cs`
 * columns. The cells it covers are '' in the rows, so formats that cannot merge cells
 * (Markdown, CSV, TSV, JSON) get the text once, in the top-left cell.
 */
export interface Merge {
  r: number;
  c: number;
  rs: number;
  cs: number;
}

/** What the serializers read. */
export interface TableModel {
  /** Rectangular rows of cell text. */
  rows: string[][];
  merges: Merge[];
  /** Alignments stated by the input (Markdown colons, a LaTeX column spec); null for none. */
  aligns: readonly (Align | null | undefined)[];
  /** The first row (or the first `headCount` rows) is a header. */
  header: boolean;
  /** Rows a LaTeX `\midrule` or an HTML `<thead>` marked as header; 0 means the first row. */
  headCount?: number;
  /** Alignment chosen per column on the page; wins over everything else. */
  override?: readonly (Align | null | undefined)[];
}

/** Limits. A merged cell spans at most this many columns. */
export const MAX_SPAN = 1000;
/** Columns in a table, as many as a spreadsheet has. */
export const MAX_COLS = 16384;
/** Cells in a table. */
export const MAX_CELLS = 2000000;
/** Cells once short rows are filled out. */
export const MAX_GRID = 4000000;

/** A table the page will not convert. The message is shown as it is. */
export class TableTooBig extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TableTooBig';
  }
}

function num(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function tooBig(kind: 'span' | 'cols' | 'grid' | 'cells', n: number): TableTooBig {
  return new TableTooBig(
    kind === 'span'
      ? `A merged cell spans ${num(n)} columns; the most this page handles is ${num(MAX_SPAN)}.`
      : kind === 'cols'
        ? `This table has ${num(n)} columns or more; the most this page handles is ${num(MAX_COLS)}, as many as a spreadsheet.`
        : kind === 'grid'
          ? `With its short rows filled out, this table would have ${num(n)} cells; the most this page converts is ${num(MAX_GRID)}.`
          : `This table has more than ${num(MAX_CELLS)} cells, the most this page converts.`,
  );
}

export function width(model: { rows: readonly (readonly string[])[] }): number {
  return model.rows[0]?.length ?? 0;
}

/** Keeps merges inside an h × w table, drops 1 × 1 ones and any that overlap an earlier one. */
export function cleanMerges(merges: readonly Merge[] | undefined, h: number, w: number): Merge[] {
  const used = new Set<number>();
  const out: Merge[] = [];
  const sorted = [...(merges ?? [])].sort((a, b) => a.r - b.r || a.c - b.c);
  for (const m of sorted) {
    const r = m.r | 0;
    const c = m.c | 0;
    if (r < 0 || c < 0 || r >= h || c >= w) continue;
    const rs = Math.max(1, Math.min(m.rs | 0, h - r));
    const cs = Math.max(1, Math.min(m.cs | 0, w - c));
    if (rs * cs === 1) continue;
    let free = true;
    for (let i = r; i < r + rs && free; i++)
      for (let j = c; j < c + cs; j++)
        if (used.has(i * w + j)) {
          free = false;
          break;
        }
    if (!free) continue;
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) used.add(i * w + j);
    out.push({ r, c, rs, cs });
  }
  return out;
}

/** A slot of `spanGrid`: the anchor of a merge, or a cell a merge covers. */
export type SpanSlot = { a: Merge; cov?: undefined } | { cov: Merge; a?: undefined } | null;

/** For each cell: null, `{ a: merge }` for an anchor, or `{ cov: merge }` for a covered cell. */
export function spanGrid(model: {
  rows: readonly (readonly string[])[];
  merges?: readonly Merge[];
}): SpanSlot[][] {
  const h = model.rows.length;
  const w = width(model);
  const g: SpanSlot[][] = [];
  for (let r = 0; r < h; r++) g.push(new Array<SpanSlot>(w).fill(null));
  for (const m of model.merges ?? []) {
    for (let i = m.r; i < m.r + m.rs; i++) {
      const row = g[i];
      if (row) for (let j = m.c; j < m.c + m.cs; j++) row[j] = { cov: m };
    }
    const anchor = g[m.r];
    if (anchor) anchor[m.c] = { a: m };
  }
  return g;
}

/**
 * How many rows the header takes: the first row (or the rows a LaTeX `\midrule` or an HTML
 * `<thead>` marked as header), plus any rows its merged cells reach into.
 */
export function headRows(
  model: Pick<TableModel, 'rows' | 'merges' | 'header' | 'headCount'>,
): number {
  if (!model.header || !model.rows.length) return 0;
  let last = Math.max(0, Math.min((model.headCount ?? 0) | 0 || 1, model.rows.length) - 1);
  let grew = true;
  while (grew) {
    grew = false;
    for (const m of model.merges) {
      if (m.r <= last && m.r + m.rs - 1 > last) {
        last = m.r + m.rs - 1;
        grew = true;
      }
    }
  }
  return last + 1;
}

/** Whether a cell starts (`bs`) or ends (`be`) with block content or a `<br>`, for HTML. */
export interface BlockEdges {
  bs?: boolean;
  be?: boolean;
}

/** A cell to lay out: its text and spans. */
export interface LayoutCell {
  text: string;
  cs?: number;
  /** Row span; 0 runs to the end of the row group, a negative span hangs upwards (LaTeX). */
  rs?: number | null;
  blk?: BlockEdges;
}

export interface LayoutOptions {
  /** The row group (thead, tbody, tfoot) of each row; a rowspan stops at the end of its group. */
  groups?: readonly number[];
  /** Rows the browser does not show; removed after layout, shortening the spans that cross them. */
  hidden?: readonly boolean[];
}

export interface Layout {
  rows: string[][];
  merges: Merge[];
  /** Some rows had slots no cell reached; they were filled with empty cells. */
  ragged: boolean;
  /** Each cell's `blk`, at its top-left slot. */
  blocks: (BlockEdges | undefined)[][];
}

// A placeholder prints nothing: it is empty, or only commands such as \cellcolor{gray}, which
// tables write under a \multirow to color the cells it covers.
const PLACEHOLDER =
  /^(\s*(\\(cellcolor|color|columncolor|hfill|hspace\*?|vspace\*?|null|relax|strut|phantom|hphantom|vphantom)(?![A-Za-z])(\[[^\]]*\])?(\{[^{}]*\})?|\\rule(\[[^\]]*\])?\{[^{}]*\}\{[^{}]*\}))*\s*$/;

export function isPlaceholder(s: string): boolean {
  return s === '' || (s.length < 200 && PLACEHOLDER.test(s));
}

type Slot = Merge | true | null | undefined;

/** Row `i` of a grid, created if missing. */
function rowAt<T>(grid: T[][], i: number): T[] {
  return grid[i] ?? (grid[i] = []);
}

/**
 * Lays out rows of cells on a grid the way HTML tables do: each cell takes the next free slot
 * in its row, and row and column spans reserve the slots they cover.
 *
 * With `placeholders` (LaTeX), rows below a `\multirow` still write an empty cell where it
 * hangs down, so an empty cell landing on a reserved slot is that placeholder and is skipped. A
 * cell with text there (LaTeX prints it over the `\multirow`) keeps its slot and its text, and
 * the `\multirow` ends above it.
 */
export function layoutCells(
  cellRows: readonly (readonly LayoutCell[])[],
  placeholders: boolean,
  opts: LayoutOptions = {},
): Layout {
  const h = cellRows.length;
  const occ: Slot[][] = [];
  const grid: (string | undefined)[][] = [];
  let blocks: (BlockEdges | undefined)[][] = [];
  let merges: Merge[] = [];
  const up: (Merge & { text: string })[] = [];
  let marks = 0;
  // The last row of each row's group.
  const end: number[] = new Array<number>(h);
  const groups = opts.groups;
  for (let r = h - 1; r >= 0; r--) {
    end[r] =
      groups && r + 1 < h && groups[r + 1] === groups[r] ? (end[r + 1] ?? r) : groups ? r : h - 1;
  }
  for (let r = 0; r < h; r++) {
    occ.push([]);
    grid.push([]);
    blocks.push([]);
  }
  cellRows.forEach((cellRow, r) => {
    let c = 0;
    const occRow = rowAt(occ, r);
    const groupEnd = end[r] ?? r;
    for (const cell of cellRow) {
      if ((cell.cs || 1) > MAX_SPAN) throw tooBig('span', cell.cs ?? 1);
      const cs = Math.max(1, cell.cs || 1);
      if (placeholders && occRow[c]) {
        if (isPlaceholder(cell.text)) {
          c += cs;
          continue;
        }
        // Text under a \multirow: end each \multirow it lands on above this row.
        if (c + cs > MAX_COLS) throw tooBig('cols', c + cs);
        for (let j0 = c; j0 < c + cs; j0++) {
          const o = occRow[j0];
          if (o && o !== true && o.r < r) {
            for (let i0 = r; i0 < o.r + o.rs; i0++)
              for (let j1 = o.c; j1 < o.c + o.cs; j1++) rowAt(occ, i0)[j1] = null;
            o.rs = r - o.r;
          }
        }
      }
      while (occRow[c]) c++;
      if (c + cs > MAX_COLS) throw tooBig('cols', c + cs);
      let rs = cell.rs == null ? 1 : cell.rs;
      if (rs < 0) {
        const urs = Math.min(-rs, r + 1);
        if ((marks += urs * cs) > MAX_CELLS) throw tooBig('cells', marks);
        up.push({ r, c, rs: urs, cs, text: cell.text });
        rs = 1;
      } else if (rs === 0) rs = groupEnd - r + 1; // HTML rowspan="0": to the end of its group
      rs = Math.max(1, Math.min(rs, groupEnd - r + 1));
      if ((marks += rs * cs) > MAX_CELLS) throw tooBig('cells', marks);
      const span: Merge | null = rs > 1 || cs > 1 ? { r, c, rs, cs } : null;
      for (let i = r; i < r + rs; i++) {
        const occI = rowAt(occ, i);
        const gridI = rowAt(grid, i);
        for (let j = c; j < c + cs; j++) {
          occI[j] = span ?? true;
          gridI[j] = '';
        }
      }
      rowAt(grid, r)[c] = cell.text;
      if (cell.blk) rowAt(blocks, r)[c] = cell.blk;
      if (span) merges.push(span);
      c += cs;
    }
  });
  if (up.length) {
    // Merges by top-left slot, so each upward \multirow replaces the ones it lands on at once.
    const at = new Map<string, Merge>();
    for (const m of merges) at.set(m.r + ',' + m.c, m);
    for (const u of up) {
      const top = u.r - u.rs + 1;
      // Rows above held placeholders for this cell (possibly \multicolumn{n}{..}{} ones).
      for (let i = top; i <= u.r; i++) {
        at.delete(i + ',' + u.c);
        const gridI = rowAt(grid, i);
        for (let j = u.c; j < u.c + u.cs; j++) gridI[j] = '';
      }
      rowAt(grid, top)[u.c] = u.text;
      // A key deleted and set again moves to the end, as with the plain object before.
      at.set(top + ',' + u.c, { r: top, c: u.c, rs: u.rs, cs: u.cs });
    }
    merges = [...at.values()];
  }
  let w = 0;
  for (const row of grid) if (row.length > w) w = row.length;
  if (h * w > MAX_GRID) throw tooBig('grid', h * w);
  // Rows with slots no cell reaches, filled with empty cells. A row with no cells of its own
  // (an empty <tr> under a rowspan) is not one: it has nothing to be short of.
  let short: boolean[] = [];
  let rows = grid.map((row, i) => {
    const out: string[] = [];
    for (let j = 0; j < w; j++) {
      const text = row[j];
      if (text == null && cellRows[i]?.length) short[i] = true;
      out.push(text ?? '');
    }
    return out;
  });
  const hidden = opts.hidden;
  if (hidden?.some(Boolean)) {
    const newIndex: number[] = [];
    const kept: string[][] = [];
    const keptShort: boolean[] = [];
    const keptBlocks: (BlockEdges | undefined)[][] = [];
    rows.forEach((row, i) => {
      if (!hidden[i]) {
        newIndex[i] = kept.length;
        kept.push(row);
        keptShort.push(!!short[i]);
        keptBlocks.push(blocks[i] ?? []);
      }
    });
    short = keptShort;
    blocks = keptBlocks;
    merges = merges
      .filter((m) => !hidden[m.r])
      .map((m) => {
        let rs = 0;
        for (let i = m.r; i < m.r + m.rs; i++) if (!hidden[i]) rs++;
        return { r: newIndex[m.r] ?? 0, c: m.c, rs, cs: m.cs };
      });
    rows = kept;
  }
  return { rows, merges: cleanMerges(merges, rows.length, w), ragged: short.some(Boolean), blocks };
}
