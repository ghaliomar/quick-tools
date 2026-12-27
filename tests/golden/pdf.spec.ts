import { expect, test, type Page } from '@playwright/test';
import { goldenPath, readGoldenBytes } from './files.ts';
import {
  captureOutputs,
  downloadCount,
  matchFileList,
  matchGolden,
  takeDownload,
} from './harness.ts';
import {
  arrangeCases,
  describePdf,
  fillCases,
  pdfFixtures,
  readZip,
  type ArrangeStep,
} from './pdf.ts';

// Records what the PDF Toolkit saves for the operations in pdf.ts, run through its page on the
// fixtures in tests/golden/pdf/fixtures/: the file name, and for each PDF its pages and form
// fields (see describePdf).

const fixture = (name: string) => goldenPath(`pdf/fixtures/${name}`);

const buttons: Record<Extract<ArrangeStep, { action: string }>['action'], string> = {
  rotateLeft: '#rotL',
  rotateRight: '#rotR',
  delete: '#delBtn',
  moveEarlier: '#moveEarlier',
  moveLater: '#moveLater',
  moveFirst: '#moveFirst',
  moveLast: '#moveLast',
};

/** Pages a fixture adds: its page count, or 1 for an image. */
async function pagesIn(name: string): Promise<number> {
  return name.endsWith('.pdf')
    ? (await describePdf(readGoldenBytes(`pdf/fixtures/${name}`))).pageCount
    : 1;
}

/** Selects exactly the pages at these positions (from 1). */
async function select(page: Page, positions: number[]) {
  await page.keyboard.press('Escape');
  const cards = page.locator('#grid .card');
  for (const at of positions) await cards.nth(at - 1).click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('#grid .card[aria-selected="true"]')).toHaveCount(positions.length);
}

/** The saved file: its name, and each PDF in it described. */
async function saved(page: Page, before: number) {
  const file = await takeDownload(page, before);
  if (file.name.endsWith('.zip')) {
    const entries = [];
    for (const entry of readZip(file.bytes))
      entries.push({ name: entry.name, pdf: await describePdf(entry.bytes) });
    return { download: file.name, files: entries };
  }
  return { download: file.name, pdf: await describePdf(file.bytes) };
}

for (const c of arrangeCases) {
  test(`PDF golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await page.goto('pdf/');
    let total = 0;
    for (const name of c.files) total += await pagesIn(name);
    await page.setInputFiles('#file', c.files.map(fixture));
    await expect(page.locator('#grid .card')).toHaveCount(total);
    await expect(page.locator('#status')).toBeEmpty();
    if (c.image) {
      await page.selectOption('#imgSize', c.image.size);
      await page.setChecked('#imgMargin', c.image.margin);
    }
    for (const step of c.steps) {
      if ('select' in step) await select(page, step.select);
      else await page.click(buttons[step.action]);
    }
    const order = await page
      .locator('#grid .card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('title')));

    const before = await downloadCount(page);
    const out = c.output;
    if ('save' in out) await page.click(out.save === 'all' ? '#saveAll' : '#saveSel');
    else {
      await page.selectOption('#splitMode', out.split);
      if (out.split === 'every') await page.fill('#everyN', String(out.pages));
      if (out.split === 'ranges') await page.fill('#ranges', out.ranges);
      await page.click('#splitBtn');
    }
    matchGolden(`pdf/${c.id}.json`, { case: c, shown: order, ...(await saved(page, before)) });
  });
}

for (const c of fillCases) {
  test(`PDF golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await page.goto('pdf/');
    await page.click('#tabFill');
    await page.setInputFiles('#fFile', fixture(c.file));
    await expect(page.locator('#fCount')).not.toBeEmpty();
    for (const [name, value] of Object.entries(c.values)) {
      const field = page.locator(`[data-field="${name}"]`);
      // Fields are drawn as their page comes into view; the list button scrolls to it.
      if (!(await field.count()))
        await page.locator('#fFieldList button', { hasText: name }).first().click();
      if ('text' in value) await field.fill(value.text);
      else if ('checked' in value) await field.setChecked(value.checked, { force: true });
      else if ('choose' in value)
        await field.and(page.locator(`[aria-label$=": ${value.choose}"]`)).check({ force: true });
      else await field.selectOption(value.select);
    }
    // The field list: label, value and kind of each field.
    const list = await page
      .locator('#fFieldList li')
      .evaluateAll((items) =>
        items.map((li) =>
          Array.from(li.querySelectorAll('.fl, .fv, .ft'), (span) => span.textContent),
        ),
      );
    if (c.flatten) await page.setChecked('#fFlatten', true);
    const before = await downloadCount(page);
    await page.click('#fSave');
    matchGolden(`pdf/${c.id}.json`, { case: c, fieldList: list, ...(await saved(page, before)) });
  });
}

test('PDF golden: no other files', () => {
  matchFileList('pdf', [
    ...pdfFixtures.map((name) => `pdf/fixtures/${name}`),
    ...[...arrangeCases, ...fillCases].map((c) => `pdf/${c.id}.json`),
  ]);
});
