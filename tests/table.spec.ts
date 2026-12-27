import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readGolden } from './golden/files.ts';
import { captureOutputs, copiedBy, downloadCount, takeDownload } from './golden/harness.ts';
import { tableTabs } from './golden/table.ts';

// Table Converter (table.html).

const KEY = 'quick-tools:table';

// As Excel, Google Sheets and LibreOffice copy merged cells (the golden case merged-spreadsheet).
const MERGED_TEXT = 'Region\tSales\t\n\tQ1\tQ2\nNorth\t10\t12.5\nSouth\t8\t9\nTotal\t\t39.5\n';
const MERGED_HTML =
  '<meta charset="utf-8"><table><tbody>' +
  '<tr><td rowspan="2">Region</td><td colspan="2">Sales</td></tr>' +
  '<tr><td>Q1</td><td>Q2</td></tr>' +
  '<tr><td>North</td><td>10</td><td>12.5</td></tr>' +
  '<tr><td>South</td><td>8</td><td>9</td></tr>' +
  '<tr><td colspan="2">Total</td><td>39.5</td></tr>' +
  '</tbody></table>';

/** Collects console errors and warnings, uncaught exceptions and failed requests. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning')
      problems.push(`console ${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('requestfailed', (request) =>
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`),
  );
  return problems;
}

const input = (page: Page) => page.getByRole('textbox', { name: 'Table' });
const info = (page: Page) => page.locator('.table-info');
const output = (page: Page) => page.locator('#table-output textarea');

/** Puts text and HTML on the system clipboard, selects the whole input and presses paste. */
async function pasteFromClipboard(page: Page, text: string, html?: string, selectAll = true) {
  await page.evaluate(
    async ({ text, html }) => {
      const items: Record<string, Blob> = {
        'text/plain': new Blob([text], { type: 'text/plain' }),
      };
      if (html) items['text/html'] = new Blob([html], { type: 'text/html' });
      await navigator.clipboard.write([new ClipboardItem(items)]);
    },
    { text, html },
  );
  await input(page).focus();
  if (selectAll) await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+V');
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('a real paste of spreadsheet cells keeps the merged cells', async ({ page }) => {
  const problems = watch(page);
  await page.goto('table.html');
  await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML);
  await expect(info(page)).toHaveText('Pasted table (HTML) · 5 rows × 3 columns · 3 merged cells');
  const region = page.locator('.table-preview th', { hasText: 'Region' });
  await expect(region).toHaveAttribute('rowspan', '2');
  await expect(page.locator('.table-preview th', { hasText: 'Sales' })).toHaveAttribute(
    'colspan',
    '2',
  );
  await expect(output(page)).toHaveValue(readGolden('table/merged-spreadsheet/table.tex'));
  await expect(
    page.getByText('Needs \\usepackage{booktabs, multirow} in the preamble.'),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

test('editing the pasted text drops the merged cells and says so', async ({ page }) => {
  await page.goto('table.html');
  await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML);
  await expect(info(page)).toContainText('3 merged cells');
  await input(page).press('End');
  await page.keyboard.type('x');
  await expect(info(page)).toContainText(
    'The merged cells of the pasted table were dropped because the text was edited.',
  );
  await expect(info(page)).not.toContainText('merged cells ·');
  await expect(page.locator('.table-preview .table-merged')).toHaveCount(0);
  await expect(info(page)).toContainText('Detected: Tab-separated');
});

test('a paste without clipboard data over the whole input counts as a new table', async ({
  page,
}) => {
  const toEnd = () =>
    input(page).evaluate((el: HTMLTextAreaElement) =>
      el.setSelectionRange(el.value.length, el.value.length),
    );
  await page.goto('table.html');
  await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML);
  await expect(info(page)).toContainText('3 merged cells');
  await toEnd();
  await page.keyboard.type('x');
  await expect(info(page)).toContainText('were dropped because the text was edited');
  // A paste that inserts nothing means nothing: the next edit is an ordinary edit, and the
  // note about the dropped merged cells stays.
  await page.keyboard.press('ControlOrMeta+A');
  await page.evaluate(() =>
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true }),
    ),
  );
  await page.waitForTimeout(50);
  await toEnd();
  await page.keyboard.type('y');
  await page.waitForTimeout(300); // the page reads the input 80 ms after the last change
  await expect(info(page)).toContainText('were dropped because the text was edited');
  // One that replaces the whole input is a new table, so the note goes.
  await page.keyboard.press('ControlOrMeta+A');
  await page.evaluate(() => {
    const box = document.activeElement as HTMLTextAreaElement;
    // Some browsers fire paste events with no clipboardData; the text still arrives.
    box.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true }));
    box.setRangeText('p,q\n1,2', 0, box.value.length, 'end');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(info(page)).toHaveText('Detected: Comma-separated · 2 rows × 2 columns');
});

test('the input comes before its settings, in the page and in keyboard order', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('table.html');
    const box = await input(page).boundingBox();
    const format = await page.getByLabel('Input format').boundingBox();
    if (!box || !format) throw new Error('not laid out');
    if (width === 1280) expect(format.x).toBeGreaterThan(box.x + box.width);
    else expect(format.y).toBeGreaterThan(box.y + box.height);
    await input(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('link', { name: 'Quick tools' })).toBeFocused();
  }
});

test('a paste that does not replace the whole input keeps the text and explains why', async ({
  page,
}) => {
  await page.goto('table.html');
  await input(page).fill('');
  await input(page).pressSequentially('a\tb\n');
  await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML, false);
  await expect(info(page)).toContainText(
    'The pasted table had merged cells. To keep them, select all and paste',
  );
  await expect(page.locator('.table-preview .table-merged')).toHaveCount(0);
});

test('a paste with only HTML on the clipboard puts the table in as tab-separated text', async ({
  page,
}) => {
  await page.goto('table.html');
  await input(page).focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.evaluate(() => {
    const box = document.activeElement as HTMLTextAreaElement;
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      'text/html',
      '<table><tr><th>Item</th><th colspan="2">Size</th></tr><tr><td>Box</td><td>1</td><td>2</td></tr></table>',
    );
    box.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  });
  await expect(input(page)).toHaveValue('Item\tSize\t\nBox\t1\t2');
  await expect(info(page)).toHaveText('Pasted table (HTML) · 2 rows × 3 columns · 1 merged cell');
});

test('Copy and Download give each output format exactly', async ({ page }) => {
  await captureOutputs(page);
  await page.goto('table.html');
  for (const { tab, ext } of tableTabs) {
    const label = {
      latex: 'LaTeX',
      md: 'Markdown',
      html: 'HTML',
      csv: 'CSV',
      tsv: 'TSV',
      json: 'JSON',
    }[tab];
    await page.getByRole('tab', { name: label, exact: true }).click();
    const copied = await copiedBy(page, () => page.getByRole('button', { name: 'Copy' }).click());
    expect(copied, ext).toBe(readGolden(`table/example/table.${ext}`));
    await expect(page.getByRole('status')).toHaveText('Copied');
  }
  // CSV keeps its CRLF line ends in the file; the box shows LF.
  await page.getByRole('tab', { name: 'CSV' }).click();
  const before = await downloadCount(page);
  await page.getByRole('button', { name: 'Download' }).click();
  const file = await takeDownload(page, before);
  expect(file.name).toBe('table.csv');
  expect(Buffer.from(file.bytes).toString('utf8')).toBe(readGolden('table/example/table.csv'));
});

test('the output tabs move with the arrow keys', async ({ page }) => {
  await page.goto('table.html');
  await page.getByRole('tab', { name: 'LaTeX' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Markdown' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('tab', { name: 'Markdown' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Markdown output' })).toBeVisible();
});

test('opens a CSV file with a byte order mark, and drops one on the input', async ({ page }) => {
  const problems = watch(page);
  await page.goto('table.html');
  await page.locator('input[type=file]').setInputFiles({
    name: 'data.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('\uFEFFName,Value\r\n"a, b",1\r\n', 'utf8'),
  });
  await expect(input(page)).toHaveValue('Name,Value\n"a, b",1\n');
  await expect(info(page)).toHaveText('Detected: Comma-separated · 2 rows × 2 columns');
  await page.getByRole('tab', { name: 'JSON' }).click();
  await expect(output(page)).toHaveValue('[\n  {\n    "Name": "a, b",\n    "Value": "1"\n  }\n]\n');

  // Dropped on the input: UTF-16 with its byte order mark.
  const bytes = [0xff, 0xfe, ...[...'x;y\n1;2\n'].flatMap((ch) => [ch.charCodeAt(0), 0])];
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'drop.txt', { type: 'text/plain' }));
    const target = document.querySelector('.table-input');
    if (!target) throw new Error('no input area');
    target.dispatchEvent(
      new DragEvent('dragover', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
    target.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes);
  await expect(input(page)).toHaveValue('x;y\n1;2\n');
  await expect(info(page)).toHaveText('Detected: Semicolon-separated · 2 rows × 2 columns');
  expect(problems).toEqual([]);
});

test('a spreadsheet file gets a message instead of being read', async ({ page }) => {
  await page.goto('table.html');
  const before = await input(page).inputValue();
  await page.locator('input[type=file]').setInputFiles({
    name: 'book.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('PK\u0003\u0004'),
  });
  await expect(page.getByRole('status')).toHaveText(
    'Spreadsheet files can’t be read here. Copy the cells and paste them instead.',
  );
  await expect(input(page)).toHaveValue(before);
});

test('clicking a column button cycles its alignment', async ({ page }) => {
  await page.goto('table.html');
  const first = page.getByRole('button', { name: /^Column 1 is/ });
  await expect(first).toHaveAccessibleName('Column 1 is left-aligned. Click to change.');
  await first.click();
  await expect(first).toHaveAccessibleName('Column 1 is center-aligned. Click to change.');
  await expect(first).toBeFocused();
  await expect(output(page)).toHaveValue(/\\begin\{tabular\}\{c r r l\}/);
  await page.getByRole('tab', { name: 'Markdown' }).click();
  await expect(output(page)).toHaveValue(/^\| +Model +\|.*\n\| :-+: \|/);
  await first.click();
  await expect(first).toHaveAccessibleName('Column 1 is right-aligned. Click to change.');
  await page.getByRole('tab', { name: 'LaTeX' }).click();
  await page.getByLabel('Align numbers on the decimal point (siunitx)').check();
  await expect(
    page.getByRole('button', { name: /^Column 2 is right-aligned/ }),
  ).toHaveAccessibleName(/siunitx S column/);
});

test('the table and settings come back after a reload', async ({ page }) => {
  await page.goto('table.html');
  await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML);
  await expect(info(page)).toContainText('3 merged cells');
  await page.getByRole('tab', { name: 'HTML' }).click();
  await page.getByRole('button', { name: /^Column 3 is/ }).click();
  await page.reload();
  await expect(input(page)).toHaveValue(MERGED_TEXT);
  await expect(info(page)).toHaveText('Pasted table (HTML) · 5 rows × 3 columns · 3 merged cells');
  await expect(page.getByRole('tab', { name: 'HTML' })).toHaveAttribute('aria-selected', 'true');
  await expect(output(page)).toHaveValue(
    /<th colspan="2" scope="colgroup" style="text-align: center">Sales<\/th>/,
  );
  // Column 3 holds numbers, so it was right-aligned; one click makes it left-aligned.
  await expect(output(page)).toHaveValue(/<th>Q2<\/th>[\s\S]*<td>12\.5<\/td>/);
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEY)) ?? 'null');
  expect(Object.keys(saved)).toEqual([
    'text',
    'mode',
    'header',
    'tab',
    'override',
    'signature',
    'rich',
    'tex',
  ]);
  expect(saved.rich.merges).toHaveLength(3);
  expect(saved.override).toEqual([null, null, 'l']);
});

test('reads state saved by the page before the port', async ({ page }) => {
  await page.addInitScript((key) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      key,
      JSON.stringify({
        text: 'a\tb\n1\t2',
        mode: 'tab',
        header: false,
        tab: 'md',
        override: [null, 'c'],
        signature: '2\u0000a\u0000b',
        rich: null,
        tex: {
          style: 'grid',
          escape: false,
          si: true,
          float: true,
          caption: 'Cap',
          label: 'tab:x',
        },
      }),
    );
  }, KEY);
  await page.goto('table.html');
  await expect(input(page)).toHaveValue('a\tb\n1\t2');
  await expect(page.getByLabel('Input format')).toHaveValue('tab');
  await expect(page.getByLabel('First row is a header')).not.toBeChecked();
  await expect(output(page)).toHaveValue(
    '|     |     |\n| --- | :-: |\n| a   |  b  |\n| 1   |  2  |\n',
  );
  await page.getByRole('tab', { name: 'LaTeX' }).click();
  await expect(page.getByLabel('Style')).toHaveValue('grid');
  await expect(page.getByLabel('Caption')).toHaveValue('Cap');
  await expect(page.getByLabel('Label')).toHaveValue('tab:x');
  await expect(output(page)).toHaveValue(
    /^\\begin\{table\}\[htbp\]\n {2}\\centering\n {2}\\caption\{Cap\}/,
  );
});

test('a LaTeX table sets the LaTeX options it was written with', async ({ page }) => {
  await page.goto('table.html');
  await pasteFromClipboard(page, readGolden('table/latex-table-float/input.txt'));
  await expect(info(page)).toContainText('LaTeX options, caption and label set from the input.');
  await expect(page.getByLabel('Style')).toHaveValue('grid');
  await expect(page.getByLabel('Table float')).toBeChecked();
  await expect(page.getByLabel('Caption')).toHaveValue('Measured values');
  await expect(output(page)).toHaveValue(readGolden('table/latex-table-float/table.tex'));
});

test('the Tab key types a tab in the input', async ({ page }) => {
  await page.goto('table.html');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(input(page)).toBeFocused();
  await page.keyboard.type('a');
  await page.keyboard.press('Tab');
  await page.keyboard.type('b');
  await expect(input(page)).toHaveValue('a\tb');
  await expect(info(page)).toContainText('Tab-separated · 1 row × 2 columns');
});

test('Escape then Tab leaves the input; Tab alone types a tab', async ({ page }) => {
  await page.goto('table.html');
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.keyboard.type('a');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Input format')).toBeFocused();
  await expect(input(page)).toHaveValue('a');
  // Back in the box, Tab types a tab again.
  await input(page).focus();
  await page.keyboard.press('Tab');
  await expect(input(page)).toBeFocused();
  // Typing after Escape turns it back on too.
  await page.keyboard.press('Escape');
  await page.keyboard.type('b');
  await page.keyboard.press('Tab');
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('a\tb\t');
});

test('a paste of HTML with two tables and no text keeps the input', async ({ page }) => {
  await page.goto('table.html');
  const before = await input(page).inputValue();
  await input(page).focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      'text/html',
      '<table><tr><td>a</td></tr></table><table><tr><td>b</td></tr></table>',
    );
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  });
  await expect(info(page)).toContainText(
    'The clipboard held more than one table and no plain text, so nothing was pasted.',
  );
  await expect(input(page)).toHaveValue(before);
});

test('fits a 390 px wide screen', async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('table.html');
  await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML);
  await expect(info(page)).toContainText('3 merged cells');
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  const small = await page.$$eval('button, select, input[type=text]', (els) =>
    els
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => ({
        what: el.textContent?.trim() || el.getAttribute('aria-label'),
        h: el.getBoundingClientRect().height,
      }))
      .filter((x) => x.h < 44),
  );
  expect(small).toEqual([]);
  expect(problems).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`passes an axe check in ${colorScheme} mode`, async ({ page }) => {
    const problems = watch(page);
    await page.emulateMedia({ colorScheme });
    await page.goto('table.html');
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
    const check = async () =>
      (await new AxeBuilder({ page }).withTags(tags).analyze()).violations.map(
        (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
      );
    expect(await check()).toEqual([]);
    await pasteFromClipboard(page, MERGED_TEXT, MERGED_HTML);
    await expect(info(page)).toContainText('3 merged cells');
    await page.getByLabel('Table float').check();
    expect(await check()).toEqual([]);
    await page.getByRole('button', { name: 'Clear' }).click();
    expect(await check()).toEqual([]);
    expect(problems).toEqual([]);
  });
}
