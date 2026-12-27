// Text input: format detection and the parser for each format.

import { MAX_CELLS, MAX_COLS, MAX_GRID, tooBig, type Align, type Merge } from '../grid';
import { DELIMS, detectDelimiter, parseDsv, stripOuterEmpty, type Delimiter } from './delimited';
import { parseLatex, looksLikeLatex, type LatexTable } from './latex';
import { looksLikeMarkdown, parseMarkdown } from './markdown';

/** The "Input format" choices. */
export type InputMode = 'auto' | Delimiter | 'md' | 'latex';
/** What a table was read as; `html` is a pasted table read from the clipboard's HTML. */
export type InputFormat = Delimiter | 'md' | 'latex' | 'html';

export const INPUT_MODES: readonly InputMode[] = [
  'auto',
  'tab',
  'comma',
  'semicolon',
  'pipe',
  'md',
  'latex',
];

export const FORMAT_NAMES: Record<InputFormat, string> = {
  tab: 'Tab-separated',
  comma: 'Comma-separated',
  semicolon: 'Semicolon-separated',
  pipe: 'Pipe-separated',
  md: 'Markdown table',
  latex: 'LaTeX tabular',
  html: 'Pasted table (HTML)',
};

export interface ParseResult {
  rows: string[][];
  merges: Merge[];
  aligns: readonly (Align | null)[];
  /** Whether the input says there is a header row; null when it does not say. */
  header: boolean | null;
  headCount: number;
  /** Null for empty input in Auto-detect. */
  format: InputFormat | null;
  /** Some rows were shorter and were padded with empty cells. */
  ragged: boolean;
  /** What a LaTeX input says about how it was written. */
  latex?: LatexTable;
}

/** The format Auto-detect picks: Markdown, then LaTeX, then the best delimiter. */
export function detectFormat(text: string): Exclude<InputFormat, 'html'> {
  return looksLikeMarkdown(text) ? 'md' : looksLikeLatex(text) ? 'latex' : detectDelimiter(text);
}

const trimCell = (c: string) => c.replace(/\r\n?/g, '\n').trim();

/** Parses text in the given mode. Throws `TableTooBig` for tables past the limits. */
export function parse(text: string, mode: InputMode): ParseResult {
  if (!text.trim()) {
    return {
      rows: [],
      merges: [],
      aligns: [],
      header: null,
      headCount: 0,
      format: mode === 'auto' ? null : mode,
      ragged: false,
    };
  }
  const format = mode !== 'auto' ? mode : detectFormat(text);
  if (format === 'latex') {
    const lx = parseLatex(text);
    return {
      rows: lx.rows.map((r) => r.map(trimCell)),
      merges: lx.merges,
      aligns: lx.aligns,
      header: lx.header,
      headCount: lx.headCount,
      format,
      ragged: false,
      latex: lx,
    };
  }
  let rows: string[][];
  let aligns: readonly (Align | null)[] = [];
  let header: boolean | null = null;
  if (format === 'md') {
    const md = parseMarkdown(text);
    rows = md.rows;
    aligns = md.aligns;
    header = md.header;
  } else {
    rows = parseDsv(text, DELIMS[format]);
    if (format === 'pipe') stripOuterEmpty(rows);
  }
  let w = 0;
  let cells = 0;
  for (const r of rows) {
    if (r.length > w) w = r.length;
    cells += r.length;
  }
  if (w > MAX_COLS) throw tooBig('cols', w);
  if (cells > MAX_CELLS) throw tooBig('cells', cells);
  if (w * rows.length > MAX_GRID) throw tooBig('grid', w * rows.length);
  const ragged = rows.some((r) => r.length !== w);
  rows = rows.map((r) => {
    const out = r.map(trimCell);
    while (out.length < w) out.push('');
    return out;
  });
  return { rows, merges: [], aligns, header, headCount: 0, format, ragged };
}
