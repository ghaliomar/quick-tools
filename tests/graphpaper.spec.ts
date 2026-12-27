import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readPngInfo } from '../src/shared/export/png';
import { PAPER_TYPES } from '../src/tools/graphpaper/settings';

// Graph Paper (graphpaper.html).

/** Collects console errors and warnings, uncaught exceptions and failed requests. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      problems.push(`console ${msg.type()}: ${msg.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('requestfailed', (request) => {
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`);
  });
  return problems;
}

const paper = (page: Page) => page.getByLabel('Paper', { exact: true });
const preview = (page: Page) => page.locator('.gp-preview svg');
const caption = (page: Page) => page.locator('.ui-preview-caption');

async function open(page: Page, hash = '', locale = 'en-GB') {
  await page.addInitScript((lang) => {
    Object.defineProperty(navigator, 'language', { get: () => lang });
  }, locale);
  await page.goto('graphpaper.html' + hash);
  await expect(preview(page)).toBeVisible();
}

async function download(page: Page, name: string | RegExp) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

test('draws every paper type without console errors', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  for (const { id } of PAPER_TYPES) {
    await paper(page).selectOption(id);
    await expect(caption(page)).not.toBeEmpty();
    await expect(caption(page).locator('.gp-error')).toHaveCount(0);
    const marks = await preview(page).locator('path, circle').count();
    expect(marks, id).toBeGreaterThan(0);
  }
  expect(problems).toEqual([]);
});

test('starts with A4 in mm, the 5 mm grid and its cell count', async ({ page }) => {
  await open(page);
  await expect(caption(page)).toHaveText('38 by 55 cells of 5 mm');
  await expect(page.getByLabel('Page size')).toHaveValue('a4');
  await expect(page.getByText(/Print at 100%/)).toBeVisible();
});

test('starts with Letter in inches in the US', async ({ page }) => {
  await open(page, '', 'en-US');
  await expect(page.getByLabel('Page size')).toHaveValue('letter');
  await expect(caption(page)).toHaveText('30 by 40 cells of 0.25 in');
});

test('saves a multi-page PDF with the exact page size', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  await page.getByRole('spinbutton', { name: 'Pages in the PDF' }).fill('3');
  const file = await download(page, 'Download PDF');
  expect(file.name).toBe('graph-paper-a4-grid-5mm.pdf');
  const doc = await PDFDocument.load(file.bytes);
  expect(doc.getPageCount()).toBe(3);
  for (const p of doc.getPages()) {
    const box = p.getMediaBox();
    expect([box.width, box.height]).toEqual([595.28, 841.89]);
  }
  expect(problems).toEqual([]);
});

test('keeps a 100-page dot grid PDF small', async ({ page }) => {
  await open(page);
  await paper(page).selectOption('dots');
  await page.getByRole('spinbutton', { name: 'Pages in the PDF' }).fill('100');
  const file = await download(page, 'Download PDF');
  expect(file.name).toBe('graph-paper-a4-dots-5mm.pdf');
  const doc = await PDFDocument.load(file.bytes);
  expect(doc.getPageCount()).toBe(100);
  expect(file.bytes.length).toBeLessThan(1_000_000);
});

test('saves the axes PDF with numbers in Helvetica, landscape', async ({ page }) => {
  await open(page);
  await paper(page).selectOption('axes');
  await page.getByLabel('Orientation').selectOption('landscape');
  const file = await download(page, 'Download PDF');
  const doc = await PDFDocument.load(file.bytes);
  const box = doc.getPage(0).getMediaBox();
  expect([box.width, box.height]).toEqual([841.89, 595.28]);
  expect(file.bytes.toString('latin1')).toContain('/BaseFont /Helvetica');
});

test('saves a PNG at 300 dpi that is 2480 by 3508 pixels on A4', async ({ page }) => {
  await open(page);
  await expect(page.getByText('2480 by 3508 px')).toBeVisible();
  const file = await download(page, 'Download PNG');
  expect(file.name).toBe('graph-paper-a4-grid-5mm-300dpi.png');
  const info = readPngInfo(file.bytes);
  expect([info.width, info.height]).toEqual([2480, 3508]);
  expect(info.dpi).toBeCloseTo(300, 1);
});

test('saves an SVG at the page size', async ({ page }) => {
  await open(page, '', 'en-US');
  await paper(page).selectOption('dots');
  const file = await download(page, 'Download SVG');
  expect(file.name).toBe('graph-paper-letter-dots-0.25in.svg');
  const text = file.bytes.toString('utf8');
  expect(text).toContain('width="8.5in" height="11in"');
  expect(text.match(/<circle /g)).toHaveLength(31 * 41);
});

test('keeps a custom page at the typed size, with no orientation', async ({ page }) => {
  await open(page, '#t=grid&p=custom&w=300mm&h=200mm&o=portrait');
  await expect(page.getByLabel('Orientation')).toHaveCount(0);
  const file = await download(page, 'Download PDF');
  expect(file.name).toBe('graph-paper-300x200mm-grid-5mm.pdf');
  const box = (await PDFDocument.load(file.bytes)).getPage(0).getMediaBox();
  expect(box.width).toBeCloseTo(850.39, 2);
  expect(box.height).toBeCloseTo(566.93, 2);
  await page.getByLabel('Page size').selectOption('a4');
  await expect(page.getByLabel('Orientation')).toBeVisible();
});

test('disables the PNG download when the image is too large', async ({ page }) => {
  await open(page, '#t=grid&p=custom&w=1200mm&h=1200mm&s=20mm&dpi=600');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
  await expect(page.getByText('Too large for a browser to draw.')).toBeVisible();
  await page.getByLabel('PNG resolution').selectOption('150');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
});

test('a share link brings back the settings', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await paper(page).selectOption('hex');
  await page.getByRole('spinbutton', { name: 'Side length' }).fill('8');
  await page.getByLabel('Hexagon top').selectOption('pointy');
  await page.getByLabel('Page size').selectOption('a3');
  await page.getByLabel('Orientation').selectOption('landscape');
  await page.getByRole('textbox', { name: 'Line color', exact: true }).fill('#336699');
  await page.getByRole('button', { name: 'Share link' }).click();
  await expect(page.getByText('Share link copied')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('graphpaper.html#t=hex&p=a3&s=8mm&top=pointy');
  const summary = await caption(page).textContent();

  const other = await context.newPage();
  await other.goto(link);
  await expect(other.getByLabel('Paper', { exact: true })).toHaveValue('hex');
  await expect(other.getByLabel('Hexagon top')).toHaveValue('pointy');
  await expect(other.getByLabel('Page size')).toHaveValue('a3');
  await expect(other.getByLabel('Orientation')).toHaveValue('landscape');
  await expect(other.getByRole('spinbutton', { name: 'Side length' })).toHaveValue('8');
  await expect(other.getByRole('textbox', { name: 'Line color', exact: true })).toHaveValue(
    '#336699',
  );
  await expect(other.locator('.ui-preview-caption')).toHaveText(summary ?? '');
});

test('keeps the settings after a reload', async ({ page }) => {
  await open(page);
  await paper(page).selectOption('music');
  await page.getByRole('spinbutton', { name: 'Staves per page' }).fill('6');
  await page.getByLabel('Units').selectOption('in');
  // The hash and the saved state are written together.
  await expect(page).toHaveURL(/u=in/);
  // Without the hash, the saved state is used.
  await page.goto('graphpaper.html');
  await expect(paper(page)).toHaveValue('music');
  await expect(page.getByRole('spinbutton', { name: 'Staves per page' })).toHaveValue('6');
  await expect(page.getByLabel('Units')).toHaveValue('in');
  const saved = await page.evaluate(() => localStorage.getItem('quick-tools:graphpaper'));
  expect(JSON.parse(saved ?? '{}')).toMatchObject({ type: 'music', staves: 6, units: 'in' });
});

test('reports margins that leave no room and blocks the downloads', async ({ page }) => {
  await open(page, '#t=grid&m=150mm');
  await expect(caption(page)).toHaveText('The margins leave no room on the page.');
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
});

test('fits a phone screen without sideways scrolling', async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  for (const id of ['axes', 'lined', 'music']) {
    await paper(page).selectOption(id);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, id).toBeLessThanOrEqual(0);
  }
  expect(problems).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('passes an axe check', async ({ page }) => {
      const problems = watch(page);
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
      await open(page);
      for (const id of ['grid', 'axes', 'lined']) {
        await paper(page).selectOption(id);
        const results = await new AxeBuilder({ page }).withTags(tags).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      }
      // With every margin shown, a background and an error.
      await page.getByLabel('A different margin on each side').check();
      await page.getByLabel('Background color').check();
      await page.getByRole('spinbutton', { name: 'Top margin' }).fill('150');
      await page.getByRole('spinbutton', { name: 'Bottom margin' }).fill('150');
      await expect(caption(page).locator('.gp-error')).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      expect(problems).toEqual([]);
    });
  });
}
