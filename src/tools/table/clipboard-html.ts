// Tables pasted from a spreadsheet or web page, read from the clipboard's HTML so merged cells
// survive. The HTML is parsed with DOMParser into an inert document (nothing in it runs or
// loads) and only the text of its cells is used; none of it reaches the page.

import {
  layoutCells,
  spanGrid,
  TableTooBig,
  type BlockEdges,
  type LayoutCell,
  type LayoutOptions,
  type Merge,
} from './grid';
import { parse, type InputMode } from './parse';
import { toTsv } from './output/tsv';

/** A pasted table laid out on a grid. */
export interface HtmlGrid {
  rows: string[][];
  merges: Merge[];
  /** True when the table marks a header (a `<thead>`, or a first row of `<th>`); else null. */
  header: true | null;
  /** Visible rows in the `<thead>`. */
  headCount: number;
  ragged: boolean;
  blocks: (BlockEdges | undefined)[][];
}

interface HtmlCell extends LayoutCell {
  th: boolean;
}

/** Cells read from clipboard HTML, before layout. */
export interface HtmlCells {
  rows: HtmlCell[][];
  header: true | null;
  caption: string;
  opts: LayoutOptions & { headCount: number };
}

const BLOCK_TAGS =
  /^(P|DIV|LI|H[1-6]|UL|OL|DL|DT|DD|BLOCKQUOTE|PRE|TR|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|FIGCAPTION|ADDRESS|ASIDE|NAV|MAIN|FORM|FIELDSET|CENTER|HR|DETAILS|SUMMARY)$/;

function inlineDisplay(n: Element): string {
  return (n as HTMLElement).style?.display ?? '';
}

/**
 * A cell's text as it reads: spaces collapsed (except in `<pre>`), `<br>` and block edges as
 * line breaks. `edges`, when given, learns whether the cell starts or ends with block content
 * or a `<br>`, which decides how browsers write the cell as plain text.
 */
export function cellText(el: Element, edges?: BlockEdges): string {
  let out = '';
  // The first and last of: text, a <br>, a block's edge.
  let first: 'text' | 'block' | null = null;
  let last: 'text' | 'block' | null = null;
  const mark = (kind: 'text' | 'block') => {
    first ??= kind;
    last = kind;
  };
  const walk = (n: Node, pre: boolean) => {
    if (n.nodeType === 3) {
      const data = (n as Text).data;
      out += pre ? data.replace(/\r\n?/g, '\n') : data.replace(/[ \t\r\n\f]+/g, ' ');
      if (/[^\s]/.test(data)) mark('text');
      return;
    }
    if (n.nodeType !== 1) return;
    const e = n as Element;
    const tag = e.tagName;
    if (tag === 'BR') {
      out += '\n';
      mark('block');
      return;
    }
    if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TEMPLATE' || tag === 'NOSCRIPT') return;
    const d = inlineDisplay(e);
    if (d === 'none') return;
    const block =
      e !== el && (d ? /^(block|flex|grid|list-item|table)$/.test(d) : BLOCK_TAGS.test(tag));
    if (block) {
      mark('block');
      if (out && !out.endsWith('\n')) out += '\n';
    }
    for (let k = e.firstChild; k; k = k.nextSibling) walk(k, pre || tag === 'PRE');
    if (block) {
      mark('block');
      if (out && !out.endsWith('\n')) out += '\n';
    }
  };
  walk(el, false);
  if (edges) {
    edges.bs = first === 'block';
    edges.be = last === 'block';
  }
  return out
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

function isHidden(el: Element): boolean {
  return Boolean((el as HTMLElement).hidden) || inlineDisplay(el) === 'none';
}

/** HTML's rules for parsing non-negative integers; null when the value is not one. */
function nonNegativeInt(value: string | null): number | null {
  if (value === null) return null;
  const m = /^[\t\n\f\r ]*([+-]?)(\d+)/.exec(value);
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] === '-' && n !== 0 ? null : n;
}

/** A cell's colspan as browsers read it: 1 to 1000. */
export function colSpanOf(td: Element): number {
  const n = nonNegativeInt(td.getAttribute('colspan'));
  return n === null || n === 0 ? 1 : Math.min(n, 1000);
}

/** A cell's rowspan as browsers read it: 0 (to the end of its row group) to 65534. */
export function rowSpanOf(td: Element): number {
  const n = nonNegativeInt(td.getAttribute('rowspan'));
  return n === null ? 1 : Math.min(n, 65534);
}

function childrenNamed(parent: Element, ...tags: string[]): Element[] {
  return [...parent.children].filter((c) => tags.includes(c.tagName));
}

/**
 * A table's rows in the order browsers give them (`HTMLTableElement.rows`): rows of `<thead>`
 * first, then rows of the table and its `<tbody>`, then rows of `<tfoot>`, each in tree order.
 */
function tableRows(table: Element): Element[] {
  const head: Element[] = [];
  const body: Element[] = [];
  const foot: Element[] = [];
  for (const child of table.children) {
    if (child.tagName === 'TR') body.push(child);
    else if (child.tagName === 'THEAD') head.push(...childrenNamed(child, 'TR'));
    else if (child.tagName === 'TBODY') body.push(...childrenNamed(child, 'TR'));
    else if (child.tagName === 'TFOOT') foot.push(...childrenNamed(child, 'TR'));
  }
  return [...head, ...body, ...foot];
}

/**
 * The cells of clipboard HTML that holds exactly one simple table, as Excel, Google Sheets,
 * Numbers, LibreOffice and web pages put there; otherwise null.
 */
export function htmlTableCells(html: string): HtmlCells | null {
  const read = readHtmlTable(html);
  return read && 'cells' in read ? read.cells : null;
}

/** Why clipboard HTML with a table was not read as one grid. */
export type HtmlRefusal = 'tables' | 'nested' | 'text';

/**
 * The cells of clipboard HTML that holds exactly one simple table, or why it was refused, with
 * whether any cell spans rows or columns; null when there is no table at all.
 */
export function readHtmlTable(
  html: string,
): { cells: HtmlCells } | { refused: HtmlRefusal; merged: boolean } | null {
  if (!html || !/<table[\s>]/i.test(html) || typeof DOMParser === 'undefined') return null;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(html, 'text/html');
  } catch {
    return null;
  }
  if (!doc.body) return null;
  for (const n of doc.querySelectorAll('style, script, template, noscript, title')) n.remove();
  const tables = [...doc.querySelectorAll('table')].filter(
    (t) => !t.parentElement?.closest('table'),
  );
  const table = tables[0];
  if (!table) return null;
  const refuse = (refused: HtmlRefusal) => ({ refused, merged: anyMerged(doc) });
  // Several tables, or a nested one: not one grid.
  if (tables.length !== 1) return refuse('tables');
  if (table.querySelector('table')) return refuse('nested');
  const rest = doc.body.cloneNode(true) as HTMLElement;
  for (const t of rest.querySelectorAll('table')) t.remove();
  if ((rest.textContent ?? '').replace(/\s+/g, '')) return refuse('text'); // other text came with the table
  const tHead = childrenNamed(table, 'THEAD')[0];
  const rows: HtmlCell[][] = [];
  const groups: number[] = [];
  const hidden: boolean[] = [];
  const sections: Node[] = [];
  let headCount = 0;
  let firstVisible: HtmlCell[] | null = null;
  for (const tr of tableRows(table)) {
    const cells: HtmlCell[] = [];
    for (const td of childrenNamed(tr, 'TD', 'TH')) {
      if (isHidden(td)) continue; // a hidden cell takes no slot, as in the browser
      const rs = rowSpanOf(td);
      const cs = colSpanOf(td);
      const th = td.tagName === 'TH';
      // Excel marks text that merely spills into empty cells as colspan="N" with
      // mso-ignore:colspan: that is N cells, not a merge.
      const spill = cs > 1 && /mso-ignore\s*:\s*colspan/i.test(td.getAttribute('style') ?? '');
      const blk: BlockEdges = {};
      cells.push({ text: cellText(td, blk), cs: spill ? 1 : cs, rs, th, blk });
      for (let k = 1; spill && k < cs; k++) cells.push({ text: '', cs: 1, rs: 1, th });
    }
    const sec: Node = tr.parentNode ?? table;
    let gi = sections.indexOf(sec);
    if (gi === -1) {
      gi = sections.length;
      sections.push(sec);
    }
    const hide = isHidden(tr) || (sec !== table && isHidden(sec as Element));
    rows.push(cells);
    groups.push(gi);
    hidden.push(hide);
    if (!hide && firstVisible === null) firstVisible = cells;
    if (!hide && tHead?.contains(tr)) headCount++;
  }
  if (!rows.length || firstVisible === null) return null;
  const visible: HtmlCell[] = firstVisible;
  const header = headCount > 0 || (visible.length > 0 && visible.every((c) => c.th)) || null;
  const captionEl = childrenNamed(table, 'CAPTION')[0];
  const caption = captionEl && !isHidden(captionEl) ? cellText(captionEl) : '';
  return { cells: { rows, header, caption, opts: { groups, hidden, headCount } } };
}

/**
 * True when a visible cell in any table spans rows or columns, counted as the layout counts
 * them: hidden cells and cells in hidden rows or sections are left out, and Excel's
 * `mso-ignore:colspan` spill is not a span.
 */
function anyMerged(doc: Document): boolean {
  for (const table of doc.querySelectorAll('table')) {
    for (const tr of tableRows(table)) {
      const sec = tr.parentNode;
      if (isHidden(tr) || (sec && sec !== table && isHidden(sec as Element))) continue;
      for (const td of childrenNamed(tr, 'TD', 'TH')) {
        if (isHidden(td)) continue;
        const cs = colSpanOf(td);
        const spill = cs > 1 && /mso-ignore\s*:\s*colspan/i.test(td.getAttribute('style') ?? '');
        if ((cs > 1 && !spill) || rowSpanOf(td) !== 1) return true;
      }
    }
  }
  return false;
}

const REFUSAL_NOTES: Record<HtmlRefusal, string> = {
  tables: 'The clipboard held more than one table, so the merged cells were not used.',
  nested: 'The clipboard held a table inside a table, so the merged cells were not used.',
  text: 'The clipboard held other text along with the table, so the merged cells were not used.',
};

/** For refused HTML with no plain text beside it, when the page pastes nothing. */
const NOT_PASTED_NOTES: Record<HtmlRefusal, string> = {
  tables: 'The clipboard held more than one table and no plain text, so nothing was pasted.',
  nested: 'The clipboard held a table inside a table and no plain text, so nothing was pasted.',
  text: 'The clipboard held a table with other content and no plain text, so nothing was pasted.',
};

/** Lays out the cells read by `htmlTableCells`. Throws `TableTooBig` past the limits. */
export function fromCells(cells: HtmlCells): HtmlGrid {
  const g = layoutCells(cells.rows, false, cells.opts);
  return {
    rows: g.rows,
    merges: g.merges,
    header: cells.header,
    headCount: cells.opts.headCount,
    ragged: g.ragged,
    blocks: g.blocks,
  };
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The plain text a browser (Chrome, checked against its real copies) writes for a table: rows
 * on lines; cells covered by a merge left out; a tab before each cell once the line has
 * something on it (so empty cells at the start of a line vanish); a cell starting with block
 * content or a `<br>` puts a line break after that tab, and one ending with them ends the line.
 */
export function webText(grid: Pick<HtmlGrid, 'rows' | 'merges' | 'blocks'>): string {
  const sg = spanGrid(grid);
  const out: string[] = [];
  grid.rows.forEach((row, r) => {
    let fresh = true;
    let line = '';
    row.forEach((text, c) => {
      if (sg[r]?.[c]?.cov) return;
      const b = grid.blocks[r]?.[c] ?? {};
      if (!fresh) line += '\t';
      if (b.bs) {
        line += '\n';
        fresh = true;
      }
      if (text) {
        line += text;
        fresh = false;
      }
      if (b.be) {
        line += '\n';
        fresh = true;
      }
    });
    out.push(line);
  });
  return out.join('\n');
}

/**
 * Text as tokens: each non-empty piece, each tab, and one break for any run of line breaks;
 * separators at the very start and end are dropped.
 */
function tokens(text: string): string[] {
  const out: string[] = [];
  for (const t of text.split(/(\t|\n)/)) {
    if (t === '\t') out.push('\t');
    else if (t === '\n') {
      if (out[out.length - 1] !== '\n') out.push('\n');
    } else if (norm(t)) out.push('=' + norm(t));
  }
  while (out.length && (out[0] === '\t' || out[0] === '\n')) out.shift();
  while (out.length && (out[out.length - 1] === '\t' || out[out.length - 1] === '\n')) out.pop();
  return out;
}

/**
 * Does the clipboard's plain text hold the same table as its HTML? A page can put different
 * data in each, and hidden rows or other quirks can make the HTML's layout disagree with the
 * text, so the HTML is used only when one of two strict checks passes:
 *
 * - Spreadsheet style (Excel, Sheets and LibreOffice write covered cells as empty fields): the
 *   text has the grid's shape and every cell is equal.
 * - Web page style: the text is what a browser writes for the HTML grid (see `webText`), up to
 *   how many line breaks it puts in a row. And the HTML must lay out as a full rectangle: a
 *   rowspan stretched over a row the page hid pushes a later row's cells one column out, which
 *   the text alone cannot show.
 *
 * A `<caption>`, which browsers put on the text's first lines, is set aside first: only lines
 * without tabs that hold exactly its lines.
 */
export function sameContent(grid: HtmlGrid, plain: string, caption: string): boolean {
  plain = plain.replace(/\r\n?/g, '\n');
  if (caption) {
    const capLines = caption.split('\n');
    const lines = plain.split('\n');
    if (
      capLines.length < lines.length &&
      capLines.every((l, i) => !lines[i]?.includes('\t') && norm(lines[i] ?? '') === norm(l))
    )
      plain = lines.slice(capLines.length).join('\n');
  }
  const h = grid.rows.length;
  const w = grid.rows[0]?.length ?? 0;
  if (!h) return false;
  // Neither check can pass for text far longer than the cells' own (spreadsheets add a
  // separator per cell and quotes; browsers line breaks): give up early on such text.
  let size = 0;
  for (const row of grid.rows) for (const c of row) size += c.length + 4;
  if (plain.length > 2 * size + 1000) return false;
  let p: string[][] | null;
  try {
    p = parse(plain, 'tab').rows;
  } catch {
    p = null;
  }
  if (
    p &&
    p.length === h &&
    p[0]?.length === w &&
    p.every((r, i) => r.every((c, j) => norm(c) === norm(grid.rows[i]?.[j] ?? '')))
  )
    return true;
  if (grid.ragged) return false;
  const a = tokens(plain);
  const b = tokens(webText(grid));
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

export interface PasteInput {
  /** The clipboard's text/plain. */
  plain: string;
  /** The clipboard's text/html. */
  html: string;
  /** The paste replaces the whole input (it was empty or all selected). */
  whole: boolean;
  mode: InputMode;
}

export interface PasteDecision {
  /** A message about the merged cells, for the info line; '' for none. */
  note: string;
  /** The pasted table to use while the input holds what the paste put there. */
  rich: HtmlGrid | null;
  /**
   * Text the page inserts itself instead of the browser's paste (the clipboard has HTML but no
   * text): the table, tab-separated. Null to let the browser paste.
   */
  insert: string | null;
  /**
   * The page cancels the paste and keeps the input as it is: the clipboard has a table it
   * cannot read and no plain text, so the browser would only clear the selection.
   */
  cancel?: true;
}

/** What a paste means for the page: merged cells to keep, a note, or text to insert. */
export function readPaste({ plain, html, whole, mode }: PasteInput): PasteDecision {
  const decision: PasteDecision = { note: '', rich: null, insert: null };
  const read = readHtmlTable(html);
  if (read && 'refused' in read) {
    if (!plain) {
      decision.note = NOT_PASTED_NOTES[read.refused];
      decision.cancel = true;
    } else if (read.merged) {
      // Only worth a note when the refused HTML had merged cells.
      decision.note = REFUSAL_NOTES[read.refused];
    }
    return decision;
  }
  const parsed = read?.cells ?? null;
  let grid: HtmlGrid | null = null;
  if (parsed) {
    try {
      grid = fromCells(parsed);
    } catch (err) {
      grid = null;
      if (err instanceof TableTooBig)
        decision.note = 'The HTML table on the clipboard was not used. ' + err.message;
    }
  }
  if (!parsed || !grid) return decision;
  if (!plain) {
    // HTML only: paste the table's text, tab-separated.
    if (grid.merges.length && whole && mode === 'auto') decision.rich = grid;
    decision.insert = toTsv({ rows: grid.rows }).replace(/\n$/, '');
    return decision;
  }
  if (!grid.merges.length) return decision; // nothing the plain text does not already have
  if (!whole)
    decision.note =
      'The pasted table had merged cells. To keep them, select all and paste so the table replaces the whole input.';
  else if (mode !== 'auto')
    decision.note =
      'Merged cells are only read in Auto-detect. Choose Auto-detect, select all and paste again.';
  else if (!sameContent(grid, plain, parsed.caption))
    decision.note =
      'The table on the clipboard and its text did not match, so the merged cells were not used.';
  else decision.rich = grid;
  return decision;
}
