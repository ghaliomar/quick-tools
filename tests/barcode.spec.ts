import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readPngInfo } from '../src/shared/export/png';
import { readGolden } from './golden/files';

// Barcode Generator (barcode/).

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

/** Starts each test with saved state, set once so that reloads keep what the page saves. */
async function seed(page: Page, state: unknown, list?: string) {
  await page.addInitScript(
    ({ state, list }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('quick-tools:barcode', JSON.stringify(state));
      if (list !== undefined) localStorage.setItem('quick-tools:barcode:batch', list);
    },
    { state, list },
  );
}

const format = (page: Page) => page.getByLabel('Format');
const content = (page: Page) => page.getByRole('textbox', { name: 'Content' });
const preview = (page: Page) => page.locator('.bc-preview svg');

async function open(page: Page) {
  await page.goto('barcode/');
  await expect(content(page)).toBeVisible();
}

async function download(page: Page, name: string | RegExp) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

const FORMATS = [
  ['code128', 'Code 128', 'ABC-12345'],
  ['gs1128', 'GS1-128', '(01)09501101530003(17)261231(10)ABC123'],
  ['ean13', 'EAN-13', '5901234123457'],
  ['ean8', 'EAN-8', '96385074'],
  ['upca', 'UPC-A', '036000291452'],
  ['upce', 'UPC-E', '04252614'],
  ['code39', 'Code 39', 'CODE 39'],
  ['itf14', 'ITF-14', '15400141288763'],
] as const;

test('renders each format from its example value', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  for (const [value, name, encoded] of FORMATS) {
    await format(page).selectOption(value);
    await expect(page.getByRole('img', { name: `${name} barcode ${encoded}` })).toBeVisible();
    await expect(page.locator('.ui-preview-caption')).toContainText(`${name} · ${encoded}`);
    expect(await preview(page).locator('path').getAttribute('d')).toMatch(/^M/);
  }
  expect(problems).toEqual([]);
});

test('reports a wrong check digit and puts in the right one', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  await format(page).selectOption('ean13');
  await content(page).fill('5901234123450');
  await expect(content(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#bc-data-error')).toHaveText(
    'The check digit (the last one) should be 7, not 0. A scanner would reject this code.',
  );
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
  await page.getByRole('button', { name: 'Use 5901234123457' }).click();
  await expect(content(page)).toHaveValue('5901234123457');
  await expect(content(page)).toBeFocused();
  await expect(content(page)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(preview(page)).toBeVisible();

  // An add-on of the wrong length marks the add-on field, not the value.
  const addon = page.getByRole('textbox', { name: 'Add-on (optional)' });
  await addon.fill('123');
  await expect(addon).toHaveAttribute('aria-invalid', 'true');
  await expect(content(page)).not.toHaveAttribute('aria-invalid', 'true');
  expect(problems).toEqual([]);
});

test('offers the EAN-13 form of a UPC-A code and reads European decimals', async ({ page }) => {
  await open(page);
  await format(page).selectOption('ean13');
  await content(page).fill('036000291452');
  await page.getByRole('button', { name: 'Use 0036000291452' }).click();
  await expect(content(page)).toHaveValue('0036000291452');

  const width = page.getByRole('spinbutton', { name: 'Bar width (X)' });
  await width.fill('0,264');
  await width.press('Enter');
  await expect(width).toHaveValue('0.264');
  await expect(page.getByText('= 80% of the standard size')).toBeVisible();
  await expect(page.locator('.ui-preview-caption')).toContainText('29.8 × 25.2 mm');
});

test('downloads SVG, PNG, PDF and EPS at the print size', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  await format(page).selectOption('ean13');
  await content(page).fill('590123412345');

  // The same file as the page wrote before the port.
  const svg = await download(page, 'Download SVG');
  expect(svg.name).toBe('barcode-ean13-5901234123457.svg');
  expect(svg.bytes.toString('utf8')).toBe(readGolden('barcode/ean13-add-check.svg'));

  await page.getByLabel('PNG resolution').selectOption('600');
  const png = await download(page, 'Download PNG');
  expect(png.name).toBe('barcode-ean13-5901234123457.png');
  const info = readPngInfo(new Uint8Array(png.bytes));
  // 113 × 78.5 modules at 8 px per module.
  expect(info.width).toBe(904);
  expect(info.height).toBe(626);
  expect(info.pixelsPerMetre).toBe(Math.round(600 / 0.0254));
  await expect(page.getByLabel('PNG resolution')).toHaveAccessibleDescription(
    '→ 904 × 626 px, 8 px per bar module (prints at 0.339 mm)',
  );

  const pdf = await download(page, 'Download PDF');
  expect(pdf.name).toBe('barcode-ean13-5901234123457.pdf');
  const text = pdf.bytes.toString('latin1');
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.endsWith('%%EOF\n')).toBe(true);
  const doc = await PDFDocument.load(pdf.bytes, { updateMetadata: false });
  expect(doc.getPageCount()).toBe(1);
  const { width, height } = doc.getPage(0).getSize();
  // 37.29 × 25.8134 mm in points.
  expect(width).toBeCloseTo((37.29 / 25.4) * 72, 2);
  expect(height).toBeCloseTo((25.8134 / 25.4) * 72, 1);
  expect(doc.getProducer()).toBe('quick-tools Barcode Generator');

  const eps = await download(page, 'Download EPS');
  expect(eps.name).toBe('barcode-ean13-5901234123457.eps');
  const ps = eps.bytes.toString('latin1');
  expect(ps.startsWith('%!PS-Adobe-3.0 EPSF-3.0\n')).toBe(true);
  expect(ps).toContain('%%BoundingBox: 0 0 106 74\n');
  expect(ps).toContain('%%DocumentNeededResources: font Helvetica\n');
  expect(ps.endsWith('showpage\n%%EOF\n')).toBe(true);
  expect(problems).toEqual([]);
});

test('copies the value and the image', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await format(page).selectOption('upca');
  await content(page).fill('03600029145');
  await page.getByRole('textbox', { name: 'Add-on (optional)' }).fill('12');
  await page.getByRole('button', { name: 'Copy value' }).click();
  await expect(page.getByRole('status')).toHaveText('Value copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('036000291452 12');
  await page.getByRole('button', { name: 'Copy image' }).click();
  await expect(page.getByRole('status')).toHaveText('Image copied');
});

test('downloads a two-page label sheet', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  await format(page).selectOption('ean13');
  await page.getByLabel('Sheet', { exact: true }).selectOption('l7160');
  await page
    .getByLabel('Values, one per line')
    .fill('590123412345\n400638133393\n978030640615\nbad');
  await page.getByRole('spinbutton', { name: 'Copies of each value' }).fill('2');
  await page.getByRole('spinbutton', { name: 'Start at label' }).fill('20');
  await page.getByLabel('Draw label outlines (for a test print)').check();
  await expect(
    page.getByText(
      '3 values × 2 copies → 6 labels on 2 pages of Avery L7160 (21 per page, starting at label 20).',
    ),
  ).toBeVisible();
  await expect(page.locator('#bc-batch-error')).toHaveText('Line 4: EAN-13 holds digits only.');
  // Line errors are tied to the list but not announced; only the short status is.
  await expect(page.locator('#bc-batch-error')).not.toHaveAttribute('aria-live');
  await expect(page.getByLabel('Values, one per line')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#bc-sheet-status')).toHaveText(
    '6 labels on 2 pages; 1 line has an error.',
  );
  await expect(page.getByText('That line is left out of the sheet.')).toBeVisible();

  const sheet = await download(page, 'Download label sheet (PDF)');
  // Focus stays on the button through the page-by-page build.
  await expect(page.getByRole('button', { name: 'Download label sheet (PDF)' })).toBeFocused();
  expect(sheet.name).toBe('labels-ean13.pdf');
  const doc = await PDFDocument.load(sheet.bytes);
  expect(doc.getPageCount()).toBe(2);
  const { width, height } = doc.getPage(0).getSize();
  expect(width).toBeCloseTo((210 / 25.4) * 72, 2);
  expect(height).toBeCloseTo((297 / 25.4) * 72, 2);

  // Changing a layout number switches the sheet to custom.
  await page.getByRole('spinbutton', { name: 'Labels down' }).fill('8');
  await expect(page.getByLabel('Sheet', { exact: true })).toHaveValue('custom');

  // Lines with errors can block the download instead.
  await page.getByLabel('Skip lines with errors').uncheck();
  await expect(page.getByRole('button', { name: 'Download label sheet (PDF)' })).toBeDisabled();
  expect(problems).toEqual([]);
});

test('keeps the label list and the settings after a reload', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  await format(page).selectOption('code39');
  await content(page).fill('HELLO');
  await page.getByLabel('Add a mod 43 check character').check();
  await page.getByLabel('Values, one per line').fill('ONE\nTWO');
  await page.getByLabel('Sheet', { exact: true }).selectOption('l7163');
  await expect(page.getByText(/2 values → 2 labels/)).toBeVisible();
  await page.reload();
  await expect(format(page)).toHaveValue('code39');
  await expect(content(page)).toHaveValue('HELLO');
  await expect(page.getByLabel('Add a mod 43 check character')).toBeChecked();
  await expect(page.getByLabel('Values, one per line')).toHaveValue('ONE\nTWO');
  await expect(page.getByLabel('Sheet', { exact: true })).toHaveValue('l7163');
  const saved = await page.evaluate(() => ({
    state: JSON.parse(localStorage.getItem('quick-tools:barcode') ?? 'null') as {
      format: string;
      data: Record<string, string>;
      fields: Record<string, unknown>;
    },
    list: localStorage.getItem('quick-tools:barcode:batch'),
  }));
  expect(saved.list).toBe('ONE\nTWO');
  expect(saved.state.format).toBe('code39');
  expect(saved.state.data.code39).toBe('HELLO');
  expect(saved.state.fields).toMatchObject({
    c39check: true,
    sheet: 'l7163',
    cols: '2',
    dpi: '300',
  });
  expect(problems).toEqual([]);
});

test('reads state saved by the page before the port', async ({ page }) => {
  await seed(
    page,
    {
      format: 'itf14',
      data: { itf14: '1540014128876' },
      sizes: { itf14: { x: 0.5, h: 30 } },
      addon: {},
      fields: { bearer: false, fg: '#003366', dpi: '96', sheet: 'custom', cols: '1', rows: '2' },
    },
    'list from before',
  );
  await open(page);
  await expect(format(page)).toHaveValue('itf14');
  await expect(page.getByRole('spinbutton', { name: 'Bar width (X)' })).toHaveValue('0.5');
  await expect(page.getByLabel('Bearer bars (frame)')).not.toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Bars', exact: true })).toHaveValue('#003366');
  await expect(page.getByLabel('PNG resolution')).toHaveValue('96');
  await expect(page.getByLabel('Sheet', { exact: true })).toHaveValue('custom');
  await expect(page.getByRole('spinbutton', { name: 'Labels across' })).toHaveValue('1');
  await expect(page.getByLabel('Values, one per line')).toHaveValue('list from before');
  await page.getByRole('button', { name: 'Standard size' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Bar width (X)' })).toHaveValue('1.016');
});

test('fits a phone screen without sideways scrolling', async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await format(page).selectOption('gs1128');
  await page.getByLabel('Values, one per line').fill('(00)106141411234567897');
  await expect(page.getByText(/1 value → 1 label/)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('passes an axe check', async ({ page }) => {
      const problems = watch(page);
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
      await open(page);
      await format(page).selectOption('ean13');
      await page.getByRole('textbox', { name: 'Add-on (optional)' }).fill('12');
      await page.getByLabel('Values, one per line').fill('590123412345\nbad');
      await expect(page.locator('#bc-batch-error')).not.toBeEmpty();
      const results = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

      // With an error and its fix button.
      await content(page).fill('5901234123450');
      await page.getByLabel('Transparent background').check();
      const invalid = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(invalid.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      expect(problems).toEqual([]);
    });
  });
}
