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

/** A result cell: line numbers as text; line text as is, or as [text, highlighted] pieces. */
export type DiffCell = { cls: string; text: string } | { cls: string; pieces: [string, boolean][] };
export type DiffRow = { fold: string } | { change?: number; cells: DiffCell[] };

/** The rows of the page's result table (`#result table.diff`) in the view it shows. */
export function readDiffRows(page: Page): Promise<DiffRow[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLTableRowElement>('#result table.diff tr'),
      (tr): DiffRow => {
        if (tr.classList.contains('fold')) return { fold: tr.textContent ?? '' };
        const cells = Array.from(tr.cells, (td): DiffCell => {
          if (!td.querySelector('.hl')) return { cls: td.className, text: td.textContent ?? '' };
          return {
            cls: td.className,
            pieces: Array.from(td.childNodes, (n): [string, boolean] => [
              n.textContent ?? '',
              n instanceof HTMLElement && n.classList.contains('hl'),
            ]),
          };
        });
        return tr.dataset.change === undefined
          ? { cells }
          : { change: Number(tr.dataset.change), cells };
      },
    ),
  );
}
