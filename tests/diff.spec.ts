import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Diff Checker (diff/): the main flow, options, files, the patch, saved settings, layout and
// accessibility.

const original = 'The quick brown fox jumps over the lazy dog.\nSecond line stays.\nprice = 10\n';
const changed = 'The quick red fox leaped over the lazy dog!\nSecond line stays.\nprice = 12\n';

const numbered = (n: number, change?: number) =>
  Array.from({ length: n }, (_, i) => (i + 1 === change ? 'changed' : `line ${i + 1}`)).join('\n') +
  '\n';

/** Opens the page and collects console errors and uncaught exceptions. */
async function open(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  await page.goto('diff/');
  await expect(page.getByRole('heading', { level: 1, name: 'Diff Checker' })).toBeVisible();
  return problems;
}

const box = (page: Page, side: 'Original' | 'Changed') => page.getByLabel(side, { exact: true });
const summary = (page: Page) => page.locator('.diff-summary');
const table = (page: Page) => page.locator('.diff-table');

async function enter(page: Page, a: string, b: string) {
  await box(page, 'Original').fill(a);
  await box(page, 'Changed').fill(b);
}

async function chooseFile(
  page: Page,
  side: 'Original' | 'Changed',
  file: { name: string; buffer: Buffer },
) {
  const chooser = page.waitForEvent('filechooser');
  const pane = page.locator('.diff-pane', { has: box(page, side) });
  await pane.getByRole('button', { name: 'Open file' }).click();
  await (await chooser).setFiles({ ...file, mimeType: 'text/plain' });
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

test.use({ viewport: { width: 1280, height: 900 } });

test('compares two texts in both views', async ({ page }) => {
  const problems = await open(page);
  await expect(page.getByText('Paste or open two texts to compare them.')).toBeVisible();
  await enter(page, original, changed);
  await expect(summary(page)).toHaveText('2 changes: \u22122 +2 lines');

  // Side by side: four cells a row, changed words marked on each side.
  await expect(page.getByRole('tab', { name: 'Side by side' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  const first = table(page).locator('tbody tr').first();
  await expect(first.locator('td')).toHaveCount(4);
  await expect(first.locator('.diff-del mark')).toHaveText(['brown', 'jumps', '.']);
  await expect(first.locator('.diff-add mark')).toHaveText(['red', 'leaped', '!']);
  await expect(first.locator('.diff-del mark').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Unified' }).click();
  const rows = table(page).locator('tbody tr');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0).locator('td.diff-txt')).toHaveClass(/diff-del/);
  await expect(rows.nth(1).locator('td.diff-txt')).toHaveClass(/diff-add/);
  await expect(rows.nth(2)).toHaveText(/22Second line stays\./);
  await expect(rows.nth(1).locator('mark')).toHaveText(['red', 'leaped', '!']);
  expect(problems).toEqual([]);
});

test('options change the comparison', async ({ page }) => {
  await open(page);
  await enter(page, original, changed);
  await expect(table(page).locator('mark').first()).toBeVisible();

  await page.getByLabel('Highlight').selectOption({ label: 'Changed characters' });
  await expect(table(page).locator('tbody tr').first().locator('.diff-add mark')).toHaveText([
    'ed',
    'lea',
    'ed',
    '!',
  ]);
  await page.getByLabel('Highlight').selectOption({ label: 'Whole lines only' });
  await expect(table(page).locator('mark')).toHaveCount(0);
  await expect(table(page).locator('.diff-txt.diff-del')).toHaveCount(2);

  await enter(page, 'Hello World\nfoo\n', 'hello world\nFOO bar\n');
  await expect(summary(page)).toHaveText('2 changes: \u22122 +2 lines');
  await page.getByLabel('Ignore case').check();
  await expect(summary(page)).toHaveText('1 change: \u22121 +1 lines');

  await enter(page, 'if (x) {\n  return 1;\n}\n', 'if(x){\n    return 1;\n}\n');
  await page.getByLabel('Ignore whitespace').check();
  await expect(summary(page)).toHaveText('No differences with the current ignore options.');
  await expect(table(page)).toHaveCount(0);

  await page.getByLabel('Ignore whitespace').uncheck();
  await page.getByLabel('Ignore case').uncheck();
  await enter(page, 'a\n\nb\nc\n', 'a\nb\n\n\nc\nd\n');
  await page.getByLabel('Ignore blank lines').check();
  await expect(summary(page)).toHaveText('1 change: \u22120 +1 line');
  await expect(page.locator('.diff-note')).toHaveText('2 changes in blank lines ignored.');
});

test('folds unchanged lines', async ({ page }) => {
  await open(page);
  await enter(page, numbered(40), numbered(40, 20));
  const folds = page.locator('.diff-fold');
  await expect(folds).toHaveCount(2);
  await expect(folds.first()).toHaveText('⋯ Show 16 unchanged lines');

  await page.getByLabel('Context').selectOption({ label: '10 lines' });
  await expect(folds.first()).toHaveText('⋯ Show 9 unchanged lines');

  await folds.first().getByRole('button').click();
  await expect(folds).toHaveCount(1);
  await expect(table(page).locator('tbody tr').first()).toHaveText(/^1line 11line 1$/);

  await page.getByLabel('Context').selectOption({ label: 'All lines' });
  await expect(folds).toHaveCount(0);
  await expect(table(page).locator('tbody tr')).toHaveCount(40);
});

test('moves between changes with the buttons and n and p', async ({ page }) => {
  await open(page);
  await page.getByLabel('Context').selectOption({ label: 'All lines' });
  await enter(page, numbered(200), numbered(200, 150).replace('line 20\n', 'line twenty\n'));
  const previous = page.getByRole('button', { name: 'Previous' });
  const next = page.getByRole('button', { name: 'Next' });
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();

  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('n');
  await expect(page.locator('tr[data-change="0"]')).toHaveClass(/diff-flash/);
  await page.keyboard.press('n');
  await expect(page.locator('tr[data-change="1"]')).toHaveClass(/diff-flash/);
  await expect(page.locator('tr[data-change="1"]')).toBeInViewport();
  await expect(next).toBeDisabled();
  await page.keyboard.press('p');
  await expect(page.locator('tr[data-change="0"]')).toHaveClass(/diff-flash/);
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(previous).toBeEnabled();
  await previous.click();
  await expect(previous).toBeDisabled();

  // Typing n in a text box types it.
  await box(page, 'Original').press('End');
  await box(page, 'Original').press('n');
  await expect(box(page, 'Original')).toHaveValue(/\nn?$/);
});

test('opens files: UTF-8, UTF-16 with a byte order mark, and binary', async ({ page }) => {
  await open(page);
  const utf16 = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('caf\u00e9\r\nna\u00efve\r\n', 'utf16le'),
  ]);
  await chooseFile(page, 'Original', { name: 'old.txt', buffer: utf16 });
  await expect(box(page, 'Original')).toHaveValue('caf\u00e9\nna\u00efve\n');
  await expect(page.getByText('old.txt · CRLF, BOM')).toBeVisible();

  await chooseFile(page, 'Changed', {
    name: 'new.txt',
    buffer: Buffer.from('caf\u00e9\nnaive\n', 'utf8'),
  });
  await expect(box(page, 'Changed')).toHaveValue('caf\u00e9\nnaive\n');
  await expect(summary(page)).toHaveText('1 change: \u22121 +1 lines');
  await expect(page.locator('.diff-note')).toContainText('line endings');
  await expect(page.locator('.diff-note')).toContainText('a byte order mark');

  await chooseFile(page, 'Changed', {
    name: 'image.png',
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  });
  await expect(page.getByRole('status')).toHaveText(
    'image.png looks like a binary file, so it can’t be compared as text.',
  );
  await expect(box(page, 'Changed')).toHaveValue('caf\u00e9\nnaive\n');

  const pane = page.locator('.diff-pane', { has: box(page, 'Original') });
  await pane.getByRole('button', { name: 'Clear' }).click();
  await expect(box(page, 'Original')).toHaveValue('');
  await expect(box(page, 'Original')).toBeFocused();
  await expect(page.getByText('old.txt')).toHaveCount(0);
});

test('takes two dropped files at once', async ({ page }) => {
  await open(page);
  const data = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['one\ntwo\n'], 'first.txt', { type: 'text/plain' }));
    dt.items.add(new File(['one\n2\n'], 'second.txt', { type: 'text/plain' }));
    return dt;
  });
  const pane = page.locator('.diff-pane').nth(1);
  await pane.dispatchEvent('dragenter', { dataTransfer: data });
  await expect(pane).toHaveClass(/diff-pane-drop/);
  await pane.dispatchEvent('drop', { dataTransfer: data });
  await expect(box(page, 'Original')).toHaveValue('one\ntwo\n');
  await expect(box(page, 'Changed')).toHaveValue('one\n2\n');
  await expect(pane).not.toHaveClass(/diff-pane-drop/);
});

test('swaps the texts and their files', async ({ page }) => {
  await open(page);
  await chooseFile(page, 'Original', { name: 'a.txt', buffer: Buffer.from('a\r\n') });
  await box(page, 'Changed').fill('b\n');
  await page.getByRole('button', { name: 'Swap' }).click();
  await expect(box(page, 'Original')).toHaveValue('b\n');
  await expect(box(page, 'Changed')).toHaveValue('a\n');
  const changedPane = page.locator('.diff-pane', { has: box(page, 'Changed') });
  await expect(changedPane.getByText('a.txt · CRLF')).toBeVisible();
});

test('downloads and copies the patch', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await expect(page.getByRole('button', { name: 'Download patch' })).toBeDisabled();
  await chooseFile(page, 'Original', {
    name: 'config.ini',
    buffer: Buffer.from('[main]\r\nkey=1\r\n'),
  });
  await chooseFile(page, 'Changed', {
    name: 'config.ini',
    buffer: Buffer.from('[main]\r\nkey=2\r\n'),
  });
  await expect(summary(page)).toHaveText('1 change: \u22121 +1 lines');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download patch' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('config.patch');
  const patch =
    '--- a/config.ini\n+++ b/config.ini\n@@ -1,2 +1,2 @@\n [main]\r\n-key=1\r\n+key=2\r\n';
  const path = await file.path();
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(path, 'utf8')).toBe(patch);

  await page.getByRole('button', { name: 'Copy patch' }).click();
  await expect(page.getByRole('status')).toHaveText('Patch copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(patch);

  // An edit keeps the file's line endings in the patch.
  await box(page, 'Changed').fill('[main]\nkey=3\n');
  await expect(summary(page)).toHaveText('1 change: \u22121 +1 lines');
  await page.getByRole('button', { name: 'Copy patch' }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('+key=3\r\n');

  // Identical texts have no patch.
  await enter(page, 'same\n', 'same\n');
  await expect(summary(page)).toHaveText('The texts are identical.');
  await expect(page.getByRole('button', { name: 'Copy patch' })).toBeDisabled();
});

test('keeps the view and options after a reload, not the texts', async ({ page }) => {
  await open(page);
  await enter(page, original, changed);
  await page.getByRole('tab', { name: 'Unified' }).click();
  await page.getByLabel('Highlight').selectOption({ label: 'Changed characters' });
  await page.getByLabel('Context').selectOption({ label: '25 lines' });
  await page.getByLabel('Ignore whitespace').check();
  await page.getByLabel('Ignore blank lines').check();
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('quick-tools:diff') ?? 'null')),
  ).toEqual({
    view: 'uni',
    inline: 'chars',
    context: '25',
    ignWs: true,
    ignCase: false,
    ignBlank: true,
  });

  await page.reload();
  await expect(page.getByRole('tab', { name: 'Unified' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Highlight')).toHaveValue('chars');
  await expect(page.getByLabel('Context')).toHaveValue('25');
  await expect(page.getByLabel('Ignore whitespace')).toBeChecked();
  await expect(page.getByLabel('Ignore case')).not.toBeChecked();
  await expect(page.getByLabel('Ignore blank lines')).toBeChecked();
  await expect(box(page, 'Original')).toHaveValue('');
});

test('reads settings saved by the page before the port', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'quick-tools:diff',
      JSON.stringify({ view: 'uni', inline: 'none', context: 'all', ignCase: true }),
    );
  });
  await open(page);
  await expect(page.getByRole('tab', { name: 'Unified' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Highlight')).toHaveValue('none');
  await expect(page.getByLabel('Context')).toHaveValue('all');
  await expect(page.getByLabel('Ignore case')).toBeChecked();
});

test('compares in a worker', async ({ page }) => {
  const workers: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));
  await open(page);
  const big = numbered(3000);
  await page.evaluate(
    ([a, b]) => {
      const set = (label: string, value: string) => {
        const el = document.getElementById(label) as HTMLTextAreaElement;
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set('diff-text-a', a ?? '');
      set('diff-text-b', b ?? '');
    },
    [big, big.replace('line 1000\n', 'line one thousand\n')],
  );
  await expect(summary(page)).toHaveText('1 change: \u22121 +1 lines');
  expect(workers.some((url) => /worker/.test(url))).toBe(true);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`passes an axe check in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const problems = await open(page);
    expect(await axe(page)).toEqual([]);
    await enter(page, numbered(30, 10), numbered(30, 12).replace('line 20', 'line 20 changed'));
    await expect(table(page)).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.getByRole('tab', { name: 'Unified' }).click();
    expect(await axe(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('defaults to the unified view and fits the screen', async ({ page }) => {
    const problems = await open(page);
    await expect(page.getByRole('tab', { name: 'Unified' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await enter(page, original, changed);
    await expect(table(page)).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    const tableBox = await table(page).boundingBox();
    expect(tableBox?.width).toBeLessThanOrEqual(390);
    expect(await axe(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
});

test('links the jsdiff license, served with the page', async ({ page, request }) => {
  await open(page);
  const link = page.locator('.diff-foot').getByRole('link', { name: 'BSD-3-Clause' });
  const href = await link.getAttribute('href');
  expect(href).toMatch(/LICENSE-jsdiff-.*\.txt$/);
  const response = await request.get(new URL(href ?? '', page.url()).href);
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('BSD 3-Clause License');
});

test('text boxes turn off spelling, completion and capitals', async ({ page }) => {
  await open(page);
  for (const side of ['Original', 'Changed'] as const) {
    const el = box(page, side);
    await expect(el).toHaveAttribute('spellcheck', 'false');
    await expect(el).toHaveAttribute('autocomplete', 'off');
    await expect(el).toHaveAttribute('autocapitalize', 'off');
  }
  await expect(page.getByText('Spaces, tabs and indentation are not compared')).toBeVisible();
  await expect(page.getByText('Added or removed empty lines do not count')).toBeVisible();
});

test('a fold is 44 px tall and opening it focuses the first line it showed', async ({ page }) => {
  await open(page);
  await enter(page, numbered(40), numbered(40, 20));
  const button = page.locator('.diff-fold button').first();
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.diff-fold')).toHaveCount(1);
  await expect(table(page).locator('tbody tr').first()).toBeFocused();
});

test('shows the busy line and cancels a slow comparison', async ({ page }) => {
  // A worker that never answers.
  await page.addInitScript(() => {
    window.Worker = class {
      addEventListener() {}
      postMessage() {}
      terminate() {}
    } as unknown as typeof Worker;
  });
  await open(page);
  await enter(page, 'a\n', 'b\n');
  const busy = page.locator('.diff-busy');
  await expect(busy).toContainText(/Comparing… \d+ s/);
  await expect(summary(page)).toBeHidden();
  await busy.getByRole('button', { name: 'Cancel' }).click();
  await expect(busy).toHaveCount(0);
  await expect(summary(page)).toHaveText(
    'Comparison cancelled. Edit either text to compare again.',
  );
  await expect(summary(page)).toBeFocused();
  await expect(page.getByText('Comparison cancelled.', { exact: true })).toBeVisible();
});

test('compares on the page where workers are not available', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    delete (window as { Worker?: unknown }).Worker;
  });
  const problems = await open(page);
  expect(await page.evaluate(() => typeof Worker)).toBe('undefined');
  await enter(page, original, changed);
  await expect(summary(page)).toHaveText('2 changes: \u22122 +2 lines');
  await expect(table(page).locator('tbody tr').first().locator('.diff-add mark')).toHaveText([
    'red',
    'leaped',
    '!',
  ]);
  await page.getByRole('button', { name: 'Copy patch' }).click();
  await expect(page.getByRole('status')).toHaveText('Patch copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('+price = 12\n');
  expect(problems).toEqual([]);
});

test.describe('file names at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('wrap, so the line ending and BOM tags stay visible', async ({ page }) => {
    await open(page);
    const name = 'a-rather-long-file-name-for-a-narrow-screen-with-a-version-2.txt';
    await chooseFile(page, 'Original', { name, buffer: Buffer.from('\ufeffa\r\n') });
    const hint = page.getByText(`${name} · CRLF, BOM`);
    await expect(hint).toBeVisible();
    const fits = await hint.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= 390,
    );
    expect(fits).toBe(true);
  });
});
