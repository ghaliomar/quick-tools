// Table Converter: the inputs recorded in tests/golden/table/.

export type TableTab = 'latex' | 'md' | 'html' | 'csv' | 'tsv' | 'json';

/** Output tabs and the extension of the file each one downloads (`table.<ext>`). */
export const tableTabs: readonly { tab: TableTab; ext: string }[] = [
  { tab: 'latex', ext: 'tex' },
  { tab: 'md', ext: 'md' },
  { tab: 'html', ext: 'html' },
  { tab: 'csv', ext: 'csv' },
  { tab: 'tsv', ext: 'tsv' },
  { tab: 'json', ext: 'json' },
];

/** LaTeX output settings; each one left out keeps what the page has. */
export interface LatexOptions {
  style?: 'booktabs' | 'grid';
  escape?: boolean;
  siunitx?: boolean;
  float?: boolean;
  caption?: string;
  label?: string;
}

export interface TableCase {
  id: string;
  /**
   * What is pasted over the whole input: plain text, and for a copy from a spreadsheet or web
   * page also HTML. Without `paste` the page keeps the example it opens with.
   */
  paste?: { text: string; html?: string };
  /** The "Input format" select; Auto-detect when left out. */
  mode?: 'auto' | 'tab' | 'comma' | 'semicolon' | 'pipe' | 'md' | 'latex';
  /** The "First row is a header" checkbox, set after pasting. */
  header?: boolean;
  /** Extra LaTeX outputs, saved as table-<name>.tex. */
  latexVariants?: Record<string, LatexOptions>;
}

export const tableCases: readonly TableCase[] = [
  {
    id: 'example',
    latexVariants: {
      grid: { style: 'grid' },
      siunitx: { siunitx: true },
      float: { float: true, caption: 'Results on the test set', label: 'tab:results' },
      'no-escape': { escape: false },
    },
  },
  {
    // As Excel, Google Sheets and LibreOffice copy merged cells: covered cells are empty
    // fields in the text, and the HTML has rowspan and colspan.
    id: 'merged-spreadsheet',
    paste: {
      text: 'Region\tSales\t\n\tQ1\tQ2\nNorth\t10\t12.5\nSouth\t8\t9\nTotal\t\t39.5\n',
      html:
        '<meta charset="utf-8"><table><tbody>' +
        '<tr><td rowspan="2">Region</td><td colspan="2">Sales</td></tr>' +
        '<tr><td>Q1</td><td>Q2</td></tr>' +
        '<tr><td>North</td><td>10</td><td>12.5</td></tr>' +
        '<tr><td>South</td><td>8</td><td>9</td></tr>' +
        '<tr><td colspan="2">Total</td><td>39.5</td></tr>' +
        '</tbody></table>',
    },
    latexVariants: { grid: { style: 'grid' } },
  },
  {
    // As a browser copies a web page table: a <thead>, merged cells left out of the text.
    id: 'merged-web-page',
    paste: {
      text: 'Name\tScores\nTest 1\tTest 2\nAda\t90\t95\nAlan\t85\t88',
      html:
        '<table><thead><tr><th rowspan="2">Name</th><th colspan="2">Scores</th></tr>' +
        '<tr><th>Test 1</th><th>Test 2</th></tr></thead>' +
        '<tbody><tr><td>Ada</td><td>90</td><td>95</td></tr><tr><td>Alan</td><td>85</td><td>88</td></tr></tbody></table>',
    },
  },
  {
    // HTML only on the clipboard: the page pastes the table's text itself.
    id: 'html-only',
    paste: {
      text: '',
      html:
        '<table><tr><th>Item</th><th colspan="2">Size</th></tr>' +
        '<tr><td>Box &amp; lid</td><td>10&nbsp;cm</td><td>20 cm</td></tr>' +
        '<tr><td>Line<br>break</td><td>1</td><td>2</td></tr></table>',
    },
  },
  {
    // input.txt keeps the CRLF line ends pasted here, but the page reads the text box, which
    // turns them into LF. A port that parses input.txt directly must turn CRLF into LF first
    // to match the recorded outputs.
    id: 'csv-quoted',
    paste: {
      text:
        'Name,Comment,Value\r\n' +
        '"Smith, J.","He said ""hi""\r\nthen left",3.5\r\n' +
        'Doe,plain,-2\r\n' +
        '"",empty name,0\r\n',
    },
  },
  {
    id: 'semicolon',
    paste: { text: 'Item;Price;Qty\nApple;1,20;3\nPear;0,95;10\n"A;B";2,00;1\n' },
  },
  { id: 'pipe', paste: { text: 'a|b|c\n1|2|3\n4|5|6\n' }, mode: 'pipe' },
  { id: 'ragged', paste: { text: 'a\tb\tc\td\n1\t2\n3\n\t\t\t4\n' } },
  {
    id: 'markdown',
    paste: {
      text:
        '| Item | Qty | Price |\n' +
        '|:-----|:---:|------:|\n' +
        '| Apple | 3 | 1.20 |\n' +
        '| Pear \\| green | 10 | 0.5 |\n' +
        '| `code` | **2** | <br> |\n',
    },
  },
  { id: 'unicode', paste: { text: 'Name\tCity\tNote\nZoë\t東京\t😀 ok\nJosé\tSão Paulo\t½\n' } },
  {
    id: 'latex-booktabs',
    paste: {
      text:
        '\\begin{tabular}{lrr}\n' +
        '\\toprule\n' +
        'Name & Value & Error \\\\\n' +
        '\\midrule\n' +
        'Alpha & 1.5 & 0.1 \\\\\n' +
        'B\\_x \\& y & 20 & 2 \\\\\n' +
        '\\multicolumn{2}{c}{Sum} & 2.1 \\\\\n' +
        '\\bottomrule\n' +
        '\\end{tabular}\n',
    },
  },
  {
    id: 'latex-table-float',
    paste: {
      text:
        '\\begin{table}[ht]\n' +
        '\\centering\n' +
        '\\caption{Measured values}\n' +
        '\\label{tab:measured}\n' +
        '\\begin{tabular}{|l|c|r|}\n' +
        '\\hline\n' +
        'Sample & Temp. (\\%) & $x$ \\\\ \\hline\n' +
        'A & 20 & 3.14 \\\\\n' +
        'B & \\textbf{25} & -2 \\\\ \\hline\n' +
        '\\end{tabular}\n' +
        '\\end{table}\n',
    },
  },
  {
    id: 'latex-longtable',
    paste: {
      text:
        '\\begin{longtable}{lll}\n' +
        '\\caption{A long table} \\label{tab:long} \\\\\n' +
        '\\toprule\n' +
        'Key & Value & Unit \\\\\n' +
        '\\midrule\n' +
        '\\endfirsthead\n' +
        'Key & Value & Unit \\\\\n' +
        '\\midrule\n' +
        '\\endhead\n' +
        'mass & 1.0 & kg \\\\\n' +
        'length & 2.5 & m \\\\\n' +
        '\\multirow{2}{*}{time} & 3 & s \\\\\n' +
        ' & 4 & s \\\\\n' +
        '\\bottomrule\n' +
        '\\end{longtable}\n',
    },
  },
  {
    id: 'latex-array',
    paste: {
      text: '$$\\left(\\begin{array}{rc|l} 1 & -2 & a \\\\ 3.5 & 4 & b_1 \\end{array}\\right)$$\n',
    },
  },
  { id: 'no-header', paste: { text: 'x\ty\n1\t2\n3\t4\n' }, header: false },
];

/** `page.json` in tests/golden/table/<case>/. */
export interface TablePageRecord {
  info: string | null;
  mode: string;
  header: boolean;
  latex: Required<LatexOptions>;
  notes: Record<string, string | null>;
  variantNotes: Record<string, string | null>;
}

/**
 * What a port must reproduce from `page.json`, besides the output files (`table.<ext>` and
 * `table-<variant>.tex`, compared exactly): whether the first row is a header and the LaTeX
 * settings taken from the input. The info line and notes are page text and may change.
 */
export function tableFacts(r: Pick<TablePageRecord, 'header' | 'latex'>) {
  return { header: r.header, latex: r.latex };
}
