// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  cellText,
  colSpanOf,
  fromCells,
  htmlTableCells,
  readPaste,
  rowSpanOf,
  sameContent,
  webText,
} from './clipboard-html';

const grid = (html: string) => {
  const cells = htmlTableCells(html);
  if (!cells) throw new Error('no table');
  return { cells, grid: fromCells(cells) };
};

// Clipboard samples written after the markup Excel, Google Sheets, Numbers and Chrome put on the
// clipboard for a table with merged cells, cut down to the parts the page reads. They are not
// captured copies.
const EXCEL = {
  html:
    '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>td{mso-number-format:General}</style></head>' +
    '<body><!--StartFragment--><table border=0 cellpadding=0 cellspacing=0 width=192>' +
    '<col width=64 span=3>' +
    '<tr height=20><td rowspan=2 height=40 class=xl65 width=64>Region</td><td colspan=2 class=xl66 width=128>Sales</td></tr>' +
    '<tr height=20><td height=20>Q1</td><td>Q2</td></tr>' +
    '<tr height=20><td height=20>North</td><td align=right>10</td><td align=right>12.5</td></tr>' +
    '<tr height=20><td colspan=3 style="mso-ignore:colspan">A note that spills over</td></tr>' +
    '<!--EndFragment--></table></body></html>',
  text: 'Region\tSales\t\n\tQ1\tQ2\nNorth\t10\t12.5\nA note that spills over\t\t\n',
};
const SHEETS = {
  html:
    '<meta charset="utf-8"><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}--></style>' +
    '<table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1"><colgroup><col width="100"/><col width="100"/></colgroup>' +
    '<tbody><tr style="height:21px;"><td rowspan="2" style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:middle;">Name</td><td style="padding:2px 3px;">a</td></tr>' +
    '<tr style="height:21px;"><td>b</td></tr></tbody></table>',
  text: 'Name\ta\n\tb',
};
const NUMBERS = {
  html:
    '<table cellspacing="0" cellpadding="0" style="border-collapse: collapse"><tbody>' +
    '<tr><td colspan="2" valign="top" style="width: 100.0px"><p class="p1"><b>Total</b></p></td></tr>' +
    '<tr><td valign="top"><p class="p1">1</p></td><td valign="top"><p class="p1">2</p></td></tr>' +
    '</tbody></table>',
  text: 'Total\t\n1\t2',
};
// As Chrome copies a table from a web page: covered cells left out of the text.
const WEB = {
  html:
    '<table><thead><tr><th rowspan="2">Name</th><th colspan="2">Scores</th></tr>' +
    '<tr><th>Test 1</th><th>Test 2</th></tr></thead>' +
    '<tbody><tr><td>Ada</td><td>90</td><td>95</td></tr></tbody></table>',
  text: 'Name\tScores\nTest 1\tTest 2\nAda\t90\t95',
};

describe('htmlTableCells and fromCells', () => {
  it('reads an Excel copy, with text spilling into empty cells as separate cells', () => {
    const { grid: g } = grid(EXCEL.html);
    expect(g.rows).toEqual([
      ['Region', 'Sales', ''],
      ['', 'Q1', 'Q2'],
      ['North', '10', '12.5'],
      ['A note that spills over', '', ''],
    ]);
    expect(g.merges).toEqual([
      { r: 0, c: 0, rs: 2, cs: 1 },
      { r: 0, c: 1, rs: 1, cs: 2 },
    ]);
    expect(g.header).toBeNull();
  });

  it('reads Google Sheets and Numbers copies', () => {
    expect(grid(SHEETS.html).grid.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 1 }]);
    const numbers = grid(NUMBERS.html).grid;
    expect(numbers.rows).toEqual([
      ['Total', ''],
      ['1', '2'],
    ]);
    expect(numbers.merges).toEqual([{ r: 0, c: 0, rs: 1, cs: 2 }]);
  });

  it('takes the header from <thead> or a first row of <th>', () => {
    const { cells, grid: g } = grid(WEB.html);
    expect(cells.header).toBe(true);
    expect(g.headCount).toBe(2);
    expect(grid('<table><tr><th>a</th></tr><tr><td>1</td></tr></table>').grid).toMatchObject({
      header: true,
      headCount: 0,
    });
  });

  it('stops a rowspan at the end of its section and leaves hidden rows out', () => {
    const g = grid(
      '<table><thead><tr><th rowspan="3">a</th><th>b</th></tr></thead>' +
        '<tbody><tr><td>1</td><td>2</td></tr><tr style="display: none"><td>x</td><td>y</td></tr>' +
        '<tr><td rowspan="0">3</td><td>4</td></tr><tr><td>5</td></tr></tbody></table>',
    ).grid;
    expect(g.rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
      ['', '5'],
    ]);
    expect(g.merges).toEqual([{ r: 2, c: 0, rs: 2, cs: 1 }]);
  });

  it('gives null for several tables, a nested table or other text', () => {
    expect(
      htmlTableCells('<table><tr><td>a</td></tr></table><table><tr><td>b</td></tr></table>'),
    ).toBeNull();
    expect(
      htmlTableCells('<table><tr><td><table><tr><td>a</td></tr></table></td></tr></table>'),
    ).toBeNull();
    expect(htmlTableCells('<p>Intro</p><table><tr><td>a</td></tr></table>')).toBeNull();
    expect(htmlTableCells('<b>no table</b>')).toBeNull();
    expect(htmlTableCells('')).toBeNull();
  });

  it('reads a visible caption', () => {
    expect(
      htmlTableCells('<table><caption>Results <br>2024</caption><tr><td>a</td></tr></table>')
        ?.caption,
    ).toBe('Results\n2024');
  });

  it('reads spans the way browsers do', () => {
    const td = (attrs: string) =>
      new DOMParser()
        .parseFromString(`<table><tr><td ${attrs}>x</td></tr></table>`, 'text/html')
        .querySelector('td') as HTMLTableCellElement;
    expect(colSpanOf(td('colspan="3"'))).toBe(3);
    expect(colSpanOf(td('colspan="0"'))).toBe(1);
    expect(colSpanOf(td('colspan=" 2x"'))).toBe(2);
    expect(colSpanOf(td('colspan="5000"'))).toBe(1000);
    expect(colSpanOf(td('colspan="-2"'))).toBe(1);
    expect(rowSpanOf(td('rowspan="0"'))).toBe(0);
    expect(rowSpanOf(td('rowspan="99999"'))).toBe(65534);
    expect(rowSpanOf(td('rowspan="x"'))).toBe(1);
  });
});

describe('cellText', () => {
  const cell = (html: string) =>
    new DOMParser()
      .parseFromString(`<table><tr><td>${html}</td></tr></table>`, 'text/html')
      .querySelector('td') as HTMLTableCellElement;

  it('collapses spaces and turns <br> and blocks into line breaks', () => {
    expect(cellText(cell('  a \n b<br>c<p>d</p>e&nbsp;f'))).toBe('a b\nc\nd\ne f');
    expect(cellText(cell('<pre>  x\n  y</pre>'))).toBe('x\ny');
    expect(cellText(cell('a<span style="display:none">hidden</span><script>s</script>b'))).toBe(
      'ab',
    );
  });

  it('notes block content at the start and end of a cell', () => {
    const edges = {};
    cellText(cell('<p>a</p>b<br>'), edges);
    expect(edges).toEqual({ bs: true, be: true });
  });
});

describe('sameContent', () => {
  it('accepts the spreadsheet copies', () => {
    for (const sample of [EXCEL, SHEETS, NUMBERS]) {
      const { cells, grid: g } = grid(sample.html);
      expect(sameContent(g, sample.text, cells.caption)).toBe(true);
      expect(sameContent(g, sample.text.replace(/\n/g, '\r\n'), cells.caption)).toBe(true);
    }
  });

  it('accepts the text a browser writes for a web page table', () => {
    const { cells, grid: g } = grid(WEB.html);
    expect(webText(g)).toBe(WEB.text);
    expect(sameContent(g, WEB.text, cells.caption)).toBe(true);
  });

  it('sets a caption on the first lines aside', () => {
    const html =
      '<table><caption>Cap</caption><tr><td colspan="2">a</td></tr><tr><td>1</td><td>2</td></tr></table>';
    const { cells, grid: g } = grid(html);
    expect(sameContent(g, 'Cap\na\t\n1\t2', cells.caption)).toBe(true);
  });

  it('refuses a grid that is not a full rectangle, even when its web text matches', () => {
    // The rowspan stretches over a hidden row, which pushes "3" into the first column.
    const html =
      '<table><tr><td rowspan="3">M</td><td>1</td></tr><tr style="display:none"><td>h</td></tr>' +
      '<tr><td>2</td></tr><tr><td>3</td></tr><tr><td>x</td><td>y</td></tr></table>';
    const { cells, grid: g } = grid(html);
    expect(g.ragged).toBe(true);
    expect(g.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 1 }]);
    const text = webText(g);
    expect(text).toBe('M\t1\n2\n3\t\nx\ty');
    expect(sameContent(g, text, cells.caption)).toBe(false);
    expect(readPaste({ plain: text, html, whole: true, mode: 'auto' }).note).toMatch(
      /did not match/,
    );
  });

  it('does not set aside a caption that is all of the plain text', () => {
    const { cells, grid: g } = grid('<table><caption>a</caption><tr><td>a</td></tr></table>');
    expect(sameContent(g, 'a', cells.caption)).toBe(true);
  });

  it('refuses text that differs from the table', () => {
    const { cells, grid: g } = grid(WEB.html);
    expect(sameContent(g, 'Name\tScores\nTest 1\tTest 2\nAda\t90\t96', cells.caption)).toBe(false);
    expect(sameContent(g, 'x'.repeat(5000), cells.caption)).toBe(false);
  });
});

describe('readPaste', () => {
  const base = { whole: true, mode: 'auto' as const };

  it('keeps merged cells when the paste replaces the input in Auto-detect and the text matches', () => {
    const d = readPaste({ ...base, plain: EXCEL.text, html: EXCEL.html });
    expect(d.rich?.merges).toHaveLength(2);
    expect(d).toMatchObject({ note: '', insert: null });
  });

  it('says why merged cells were not used', () => {
    expect(readPaste({ ...base, whole: false, plain: EXCEL.text, html: EXCEL.html }).note).toMatch(
      /select all and paste/,
    );
    expect(readPaste({ ...base, mode: 'tab', plain: EXCEL.text, html: EXCEL.html }).note).toMatch(
      /only read in Auto-detect/,
    );
    const mismatch = readPaste({ ...base, plain: 'other\ttext', html: EXCEL.html });
    expect(mismatch.note).toMatch(/did not match/);
    expect(mismatch.rich).toBeNull();
  });

  it('says why HTML that is not one table was not used, when it had merged cells', () => {
    const merged = '<table><tr><td colspan="2">a</td></tr><tr><td>1</td><td>2</td></tr></table>';
    const plain = 'a\t\n1\t2';
    expect(readPaste({ ...base, plain, html: merged + merged }).note).toBe(
      'The clipboard held more than one table, so the merged cells were not used.',
    );
    expect(readPaste({ ...base, plain, html: '<p>Intro</p>' + merged }).note).toBe(
      'The clipboard held other text along with the table, so the merged cells were not used.',
    );
    expect(
      readPaste({
        ...base,
        plain,
        html: '<table><tr><td rowspan="2"><table><tr><td>n</td></tr></table></td></tr></table>',
      }).note,
    ).toBe('The clipboard held a table inside a table, so the merged cells were not used.');
    // Excel's spill and hidden cells or rows are not merged cells.
    const spill =
      '<table><tr><td colspan="3" style="mso-ignore:colspan">Long note</td></tr><tr><td>a</td><td>b</td><td>c</td></tr></table>';
    expect(readPaste({ ...base, plain: 'x', html: '<p>note</p>' + spill }).note).toBe('');
    const hidden =
      '<table><tr><td colspan="2" style="display:none">h</td><td>a</td></tr>' +
      '<tr style="display:none"><td rowspan="2">r</td></tr><tr><td>b</td></tr></table>' +
      '<table><tbody style="display:none"><tr><td colspan="2">s</td></tr></tbody><tbody><tr><td>c</td></tr></tbody></table>';
    expect(readPaste({ ...base, plain: 'x', html: hidden }).note).toBe('');
    // Without merged cells there is nothing to explain.
    const plainTable = '<table><tr><td>a</td></tr></table>';
    expect(readPaste({ ...base, plain: 'a', html: plainTable + plainTable }).note).toBe('');
  });

  it('cancels a paste of refused HTML with no plain text, and says so', () => {
    const table = '<table><tr><td>a</td></tr></table>';
    expect(readPaste({ ...base, plain: '', html: table + table })).toEqual({
      note: 'The clipboard held more than one table and no plain text, so nothing was pasted.',
      rich: null,
      insert: null,
      cancel: true,
    });
    expect(readPaste({ ...base, plain: '', html: '<p>x</p>' + table }).note).toBe(
      'The clipboard held a table with other content and no plain text, so nothing was pasted.',
    );
    // With plain text the browser pastes it as usual.
    expect(readPaste({ ...base, plain: 'a', html: table + table }).cancel).toBeUndefined();
  });

  it('says nothing for a table without merged cells', () => {
    expect(
      readPaste({ ...base, plain: 'a\tb', html: '<table><tr><td>a</td><td>b</td></tr></table>' }),
    ).toEqual({
      note: '',
      rich: null,
      insert: null,
    });
  });

  it('inserts the table as tab-separated text when the clipboard has only HTML', () => {
    const d = readPaste({ ...base, plain: '', html: NUMBERS.html });
    expect(d.insert).toBe('Total\t\n1\t2');
    expect(d.rich?.merges).toHaveLength(1);
    expect(readPaste({ ...base, whole: false, plain: '', html: NUMBERS.html }).rich).toBeNull();
  });

  it('says why a table too big to lay out was not used', () => {
    const html =
      '<table><tr><td colspan="1000">a</td><td colspan="1000">b</td></tr>'.repeat(1) +
      '<tr>' +
      '<td colspan="1000">x</td>'.repeat(17) +
      '</tr></table>';
    expect(readPaste({ ...base, plain: 'a', html }).note).toMatch(
      /^The HTML table on the clipboard was not used\. This table has/,
    );
  });
});

describe('inert parsing', () => {
  afterEach(() => {
    delete (window as { pwned?: boolean }).pwned;
  });

  it('runs nothing in the pasted HTML and adds nothing to the page', () => {
    const before = document.body.innerHTML;
    const html =
      '<table><tr><td rowspan="2"><img src="x" onerror="window.pwned=true">a<script>window.pwned=true</script></td><td>b</td></tr><tr><td>c</td></tr></table>';
    const d = readPaste({ plain: 'a\tb\n\tc', html, whole: true, mode: 'auto' });
    expect(d.rich?.rows).toEqual([
      ['a', 'b'],
      ['', 'c'],
    ]);
    expect((window as { pwned?: boolean }).pwned).toBeUndefined();
    expect(document.body.innerHTML).toBe(before);
  });
});
