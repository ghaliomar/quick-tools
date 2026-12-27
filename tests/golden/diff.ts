import type { Page } from '@playwright/test';

// Diff Checker: the text pairs recorded in tests/golden/diff/, and how the result table is read.

export interface DiffSide {
  text: string;
  /**
   * Open the text as a file with this name instead of typing it. Text boxes turn CRLF into LF
   * and the page drops a byte order mark, so line endings and BOMs only survive in files.
   */
  file?: string;
}

export interface DiffOptions {
  inline?: 'words' | 'chars' | 'none';
  ignoreWhitespace?: boolean;
  ignoreCase?: boolean;
  ignoreBlankLines?: boolean;
  /** Unchanged lines shown around each change. */
  context?: '3' | '10' | '25' | 'all';
}

export interface DiffCase {
  id: string;
  a: DiffSide;
  b: DiffSide;
  options?: DiffOptions;
}

const numbered = (n: number, change: (i: number) => string | null) =>
  Array.from({ length: n }, (_, i) => change(i + 1) ?? `line ${i + 1}`).join('\n') + '\n';

const words = {
  a: 'The quick brown fox jumps over the lazy dog.\nSecond line stays.\nprice = 10\n',
  b: 'The quick red fox leaped over the lazy dog!\nSecond line stays.\nprice = 12\n',
};

export const diffCases: readonly DiffCase[] = [
  { id: 'identical', a: { text: 'alpha\nbeta\ngamma\n' }, b: { text: 'alpha\nbeta\ngamma\n' } },
  {
    id: 'insert-only',
    a: { text: 'one\ntwo\nthree\n' },
    b: { text: 'zero\none\ntwo\ntwo and a half\nthree\nfour\n' },
  },
  {
    id: 'delete-only',
    a: { text: 'zero\none\ntwo\ntwo and a half\nthree\nfour\n' },
    b: { text: 'one\ntwo\nthree\n' },
  },
  {
    id: 'reordered',
    a: { text: 'apple\nbanana\ncherry\ndate\n' },
    b: { text: 'date\ncherry\nbanana\napple\n' },
  },
  { id: 'moved-block', a: { text: 'a\nb\nc\nd\ne\nf\n' }, b: { text: 'a\ne\nf\nb\nc\nd\n' } },
  { id: 'words', a: { text: words.a }, b: { text: words.b } },
  { id: 'chars', a: { text: words.a }, b: { text: words.b }, options: { inline: 'chars' } },
  { id: 'whole-lines', a: { text: words.a }, b: { text: words.b }, options: { inline: 'none' } },
  {
    id: 'unrelated-lines',
    a: { text: 'first\ncompletely different text here\nlast\n' },
    b: { text: 'first\nnothing alike at all, really\nlast\n' },
  },
  {
    id: 'crlf-vs-lf',
    a: { text: 'one\r\ntwo\r\nthree\r\n', file: 'notes.txt' },
    b: { text: 'one\ntwo\nthree\n' },
  },
  {
    id: 'crlf-vs-lf-files',
    a: { text: 'one\r\ntwo\r\nthree\r\n', file: 'windows.txt' },
    b: { text: 'one\n2\nthree\n', file: 'unix.txt' },
  },
  {
    id: 'mixed-endings',
    a: { text: 'a\r\nb\nc\r\n', file: 'mixed.txt' },
    b: { text: 'a\nb\nc\n' },
  },
  { id: 'bom', a: { text: '\ufeffx\ny\n', file: 'bom.txt' }, b: { text: 'x\ny\n' } },
  { id: 'trailing-newline', a: { text: 'a\nb\n' }, b: { text: 'a\nb' } },
  { id: 'trailing-newline-and-change', a: { text: 'a\nb\nc' }, b: { text: 'a\nB\nc\n' } },
  { id: 'empty-original', a: { text: '' }, b: { text: 'new\ntext\n' } },
  {
    id: 'same-file-name',
    a: { text: '[main]\nkey=1\n', file: 'config.ini' },
    b: { text: '[main]\nkey=2\n', file: 'config.ini' },
  },
  {
    id: 'folds',
    a: { text: numbered(40, () => null) },
    b: { text: numbered(40, (i) => (i === 5 ? 'line five' : i === 35 ? 'line 35 changed' : null)) },
  },
  {
    id: 'folds-context-10',
    a: { text: numbered(40, () => null) },
    b: { text: numbered(40, (i) => (i === 5 ? 'line five' : i === 35 ? 'line 35 changed' : null)) },
    options: { context: '10' },
  },
  {
    id: 'ignore-whitespace',
    a: { text: 'if (x) {\n  return 1;\n}\n' },
    b: { text: 'if(x){\n    return 1;\n}\n' },
    options: { ignoreWhitespace: true },
  },
  {
    id: 'ignore-case',
    a: { text: 'Hello World\nfoo\n' },
    b: { text: 'hello world\nFOO bar\n' },
    options: { ignoreCase: true },
  },
  {
    id: 'ignore-blank-lines',
    a: { text: 'a\n\nb\nc\n' },
    b: { text: 'a\nb\n\n\nc\nd\n' },
    options: { ignoreBlankLines: true },
  },
];

/** Highlighted and plain pieces of a line, when only part of it changed. */
export type Pieces = [text: string, highlighted: boolean][];

/** One side of a side-by-side row: line number (from 1) and text. */
export interface DiffLine {
  line: number;
  text: string;
  pieces?: Pieces;
}

/**
 * A row of the side-by-side view. `eq`: unchanged; `chg`: changed (a side is null where the
 * other text has no line); `ign`: a change in blank lines that the options ignore; `fold`:
 * unchanged lines hidden behind a "Show" button. `change` numbers the first row of each change.
 */
export type SideBySideRow =
  | { kind: 'eq' | 'chg' | 'ign'; a: DiffLine | null; b: DiffLine | null; change?: number }
  | { kind: 'fold'; hidden: number };

/** A row of the unified view: a line of the original (`del`), of the changed text (`add`), of both (`eq`), or ignored (`ign`). */
export type UnifiedRow =
  | {
      kind: 'eq' | 'del' | 'add' | 'ign';
      a: number | null;
      b: number | null;
      text: string;
      pieces?: Pieces;
      change?: number;
    }
  | { kind: 'fold'; hidden: number };

/**
 * The rows of the result table the page shows (`#result table.diff`), in the shape a port can
 * build from its own model. Line kinds come from the page's comparison core (`diffCore`), run
 * on the same texts and options, since the table draws unchanged and ignored lines alike.
 */
export function readDiffRows(page: Page, c: DiffCase, view: 'sbs'): Promise<SideBySideRow[]>;
export function readDiffRows(page: Page, c: DiffCase, view: 'uni'): Promise<UnifiedRow[]>;
export function readDiffRows(
  page: Page,
  c: DiffCase,
  view: 'sbs' | 'uni',
): Promise<SideBySideRow[] | UnifiedRow[]> {
  const o = c.options ?? {};
  const rows = page.evaluate(
    ({ a, b, view, opts }) => {
      type Model = {
        blocks: {
          type: string;
          a: number;
          b: number;
          len: number;
          aLen: number;
          bLen: number;
          ignored?: boolean;
        }[];
      };
      const w = window as unknown as {
        diffCore: (lib: unknown) => { compute: (a: string, b: string, o: object) => Model };
        jsdiffLib: () => unknown;
      };
      const model = w.diffCore(w.jsdiffLib()).compute(a, b, opts);
      const kindA: string[] = [];
      const kindB: string[] = [];
      for (const bl of model.blocks) {
        if (bl.type === 'eq') {
          for (let k = 0; k < bl.len; k++) kindA[bl.a + k] = kindB[bl.b + k] = 'eq';
        } else {
          const kind = bl.ignored ? 'ign' : 'chg';
          for (let k = 0; k < bl.aLen; k++) kindA[bl.a + k] = kind;
          for (let k = 0; k < bl.bLen; k++) kindB[bl.b + k] = kind;
        }
      }
      const content = (td: HTMLTableCellElement | undefined) => {
        const text = td?.textContent ?? '';
        if (!td?.querySelector('.hl')) return { text };
        const pieces = Array.from(td.childNodes, (n): [string, boolean] => [
          n.textContent ?? '',
          n instanceof HTMLElement && n.classList.contains('hl'),
        ]);
        return { text, pieces };
      };
      const num = (td: HTMLTableCellElement | undefined) =>
        td?.textContent ? Number(td.textContent) : null;
      return Array.from(
        document.querySelectorAll<HTMLTableRowElement>('#result table.diff tr'),
        (tr) => {
          if (tr.classList.contains('fold')) {
            return { kind: 'fold', hidden: Number(/\d+/.exec(tr.textContent ?? '')?.[0] ?? 0) };
          }
          const cells = Array.from(tr.cells);
          const change =
            tr.dataset.change === undefined ? {} : { change: Number(tr.dataset.change) };
          if (view === 'sbs') {
            const la = num(cells[0]);
            const lb = num(cells[2]);
            const side = (line: number | null, td: HTMLTableCellElement | undefined) =>
              line === null ? null : { line, ...content(td) };
            const kind = la !== null ? kindA[la - 1] : lb !== null ? kindB[lb - 1] : 'eq';
            return { kind, a: side(la, cells[1]), b: side(lb, cells[3]), ...change };
          }
          const la = num(cells[0]);
          const lb = num(cells[1]);
          const txt = cells[2];
          const base = la !== null ? kindA[la - 1] : lb !== null ? kindB[lb - 1] : 'eq';
          const kind = txt?.classList.contains('del')
            ? 'del'
            : txt?.classList.contains('add')
              ? 'add'
              : base;
          return { kind, a: la, b: lb, ...content(txt), ...change };
        },
      );
    },
    {
      a: c.a.text,
      b: c.b.text,
      view,
      opts: {
        ignoreWhitespace: !!o.ignoreWhitespace,
        ignoreCase: !!o.ignoreCase,
        ignoreBlankLines: !!o.ignoreBlankLines,
        inline: o.inline ?? 'words',
      },
    },
  );
  return rows as Promise<SideBySideRow[] | UnifiedRow[]>;
}

/** A file in tests/golden/diff/ (the patch itself is in `<case>.patch`). */
export interface DiffRecord {
  summary: string | null;
  note: string | null;
  patch: string | null;
  sideBySide: SideBySideRow[];
  unified: UnifiedRow[];
}

/**
 * What a port must reproduce for a text pair: the patch text (null when the texts are
 * identical) and the rows of both views. The summary, the note and the patch file name are
 * page text and may change.
 */
export function diffFacts(r: Pick<DiffRecord, 'sideBySide' | 'unified'>, patch: string | null) {
  return { patch, sideBySide: r.sideBySide, unified: r.unified };
}
