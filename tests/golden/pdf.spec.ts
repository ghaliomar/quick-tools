import { expect, test, type Page } from '@playwright/test';
import { goldenPath } from './files.ts';
import { captureOutputs, downloadCount, takeDownload, goldenSpec } from './harness.ts';
import { arrangeCases, describePdf, fillCases, pdfFixtures, readZip } from './pdf.ts';

// Records what the PDF Toolkit saves for the operations in pdf.ts, run through its page on the
// fixtures in tests/golden/pdf/fixtures/: the file name, and for each PDF its pages and form
// fields (see describePdf).
//
// Both pages that made these records are gone: the legacy PDF page (public/pdf/index.html) and
// the legacy Fill & sign code (src/tools/pdf/sign/legacy/sign.js). The records are frozen and
// every test here is skipped. tests/pdf.spec.ts and src/tools/pdf/golden.test.ts compare the
// Arrange page with them, and tests/pdf-sign.spec.ts and src/tools/pdf/sign/golden.test.ts the
// Fill & sign page. The tests below stay as the record of how the files were made.

const golden = goldenSpec('pdf', 'src/tools/pdf/sign/legacy/sign.js', () => [
  ...pdfFixtures.map((name) => `pdf/fixtures/${name}`),
  ...[...arrangeCases, ...fillCases].map((c) => `pdf/${c.id}.json`),
]);

const fixture = (name: string) => goldenPath(`pdf/fixtures/${name}`);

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

for (const c of fillCases) {
  test(`PDF golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await page.goto('pdf/sign/');
    // The load event comes before the legacy code has run; a file chosen sooner is ignored.
    await page.locator('#app[data-ready]').waitFor();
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
    golden.match(`pdf/${c.id}.json`, { case: c, fieldList: list, ...(await saved(page, before)) });
  });
}
