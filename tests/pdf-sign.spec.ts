import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFTextField,
  PDFCheckBox,
  PDFOptionList,
  PDFDropdown,
  PDFRadioGroup,
} from 'pdf-lib';
import { goldenPath, readGoldenBytes, readGoldenJson } from './golden/files.ts';
import { describePdf, fillCases, pdfFacts, type PdfRecord } from './golden/pdf.ts';
import { goldenOverrides } from './pdf-sign/golden.ts';

// The PDF Toolkit's Fill & sign page (pdf/sign/): filling every kind of field, flattening, XFA
// forms, text no standard font has, signatures drawn, typed and uploaded, placing, moving and
// resizing with the mouse, touch and the keyboard, rotated and cropped pages, saving, the saved
// style, accessibility and the narrow layout. The golden cases recorded from the legacy page
// run through the page too.

const golden = (name: string) => goldenPath(`pdf/fixtures/${name}`);
const fixture = (name: string) => new URL(`./pdf-sign/fixtures/${name}`, import.meta.url).pathname;

/** Opens the page and collects console errors and uncaught exceptions. */
async function open(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  // Everything, the fonts included, comes from this site.
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.hostname !== '127.0.0.1')
      problems.push(`request to another host: ${request.url()}`);
  });
  const response = await page.goto('pdf/sign/');
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole('heading', { level: 1, name: 'PDF Toolkit: Fill & sign' }),
  ).toBeVisible();
  await page.locator('#app[data-ready]').waitFor();
  return problems;
}

/** Opens a PDF and waits until its pages are listed. */
async function openPdf(page: Page, path: string, pages: number) {
  await page.setInputFiles('#sign-file-input', path);
  await expect(page.locator('.sign-page')).toHaveCount(pages);
  await expect(page.locator('#sign-count')).toHaveText(
    `${pages} ${pages === 1 ? 'page' : 'pages'}`,
  );
}

/** Clicks Download PDF and returns the saved file. */
async function save(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#sign-save')]);
  const path = await file.path();
  const { readFile } = await import('node:fs/promises');
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile(path)) };
}

const field = (page: Page, name: string) => page.locator(`[data-field="${name}"]`);

/** Draws a stroke on the signature pad with the mouse. */
async function drawSignature(page: Page) {
  const pad = page.locator('#sign-pad');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error('no pad');
  await page.mouse.move(box.x + 30, box.y + 80);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++)
    await page.mouse.move(box.x + 30 + i * 15, box.y + 80 - Math.sin(i / 2) * 30);
  await page.mouse.up();
  await expect(page.locator('#sign-preview img')).toBeVisible();
}

const placed = (page: Page) => page.locator('.sign-placed');
async function viewOf(item: Locator) {
  const v = await item.getAttribute('data-view');
  return (v ?? '').split(' ').map(Number) as [number, number, number, number];
}

test.describe('golden cases', () => {
  for (const c of fillCases) {
    test(c.id, async ({ page }) => {
      const problems = await open(page);
      await openPdf(page, golden(c.file), c.file === 'form.pdf' ? 2 : 1);
      for (const [name, value] of Object.entries(c.values)) {
        const input = field(page, name);
        if ('text' in value) await input.fill(value.text);
        else if ('checked' in value) await input.setChecked(value.checked);
        else if ('choose' in value)
          await input.and(page.locator(`[aria-label$=": ${value.choose}"]`)).check();
        else await input.selectOption({ label: value.select });
      }
      if (c.flatten) await page.check('#sign-flatten');
      const file = await save(page);
      const record = readGoldenJson<PdfRecord>(`pdf/${c.id}.json`);
      expect(file.name).toBe(record.download);
      const input = await describePdf(readGoldenBytes(`pdf/fixtures/${c.file}`));
      const expected = pdfFacts(record, input);
      goldenOverrides(c.id, expected);
      expect(pdfFacts({ download: file.name, pdf: await describePdf(file.bytes) }, input)).toEqual(
        expected,
      );
      expect(problems).toEqual([]);
    });
  }
});

test('fills every kind of field', async ({ page }) => {
  const problems = await open(page);
  await openPdf(page, fixture('fields.pdf'), 2);
  await expect(page.locator('#sign-form-note')).toContainText('14 fields, 1 required (marked *)');
  await field(page, 'single').fill('One line');
  await field(page, 'multi').fill('Line one\nLine two');
  await field(page, 'comb').fill('ABCDEFGH');
  await expect(field(page, 'comb')).toHaveValue('ABCDEF');
  await field(page, 'short').fill('123456789');
  await expect(field(page, 'short')).toHaveValue('12345');
  await field(page, 'secret').fill('hunter2');
  await expect(field(page, 'locked')).toHaveAttribute('readonly', '');
  await expect(field(page, 'needed')).toHaveAttribute('required', '');
  await field(page, 'tick').check();
  await field(page, 'size').and(page.locator('[aria-label$=": large"]')).check();
  await field(page, 'fruit').selectOption('Pear');
  await field(page, 'city').fill('Paris');
  await field(page, 'colors').selectOption(['Red', 'Blue']);
  await page.locator('.sign-page[data-page="1"]').scrollIntoViewIfNeeded();
  await field(page, 'turned').fill('Sideways');
  await expect(page.locator('.sign-fields [data-name="single"] .sign-list-value')).toHaveText(
    'One line,',
  );
  await expect(page.locator('.sign-fields [data-name="secret"] .sign-list-value')).toHaveText(
    '•••,',
  );

  const { bytes } = await save(page);
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  const text = (n: string) => form.getField(n) as PDFTextField;
  expect(text('single').getText()).toBe('One line');
  expect(text('multi').getText()).toBe('Line one\nLine two');
  expect(text('comb').getText()).toBe('ABCDEF');
  expect(text('short').getText()).toBe('12345');
  expect(text('secret').getText()).toBeUndefined();
  expect(text('locked').getText()).toBe('Fixed');
  expect(text('turned').getText()).toBe('Sideways');
  expect((form.getField('tick') as PDFCheckBox).isChecked()).toBe(true);
  expect((form.getField('size') as PDFRadioGroup).getSelected()).toBe('large');
  expect((form.getField('fruit') as PDFDropdown).getSelected()).toEqual(['Pear']);
  expect((form.getField('city') as PDFDropdown).getSelected()).toEqual(['Paris']);
  expect((form.getField('colors') as PDFOptionList).getSelected()).toEqual(['Red', 'Blue']);
  // Every changed field has a look that shows its value, for readers that do not draw fields.
  const facts = await describePdf(bytes);
  const shown = (n: string) => facts.fields.find((f) => f.name === n)?.widgets[0]?.appearance?.text;
  expect(shown('single')).toEqual(['One line']);
  expect(shown('multi')).toEqual(['Line one', 'Line two']);
  expect(shown('comb')).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  expect(shown('secret')).toEqual(['********']);
  expect(shown('city')).toEqual(['Paris']);
  expect(shown('colors')).toEqual(['Red', 'Green', 'Blue']);
  expect(problems).toEqual([]);
});

test('flattens the form into the pages', async ({ page }) => {
  await open(page);
  await openPdf(page, fixture('fields.pdf'), 2);
  await field(page, 'single').fill('Flat');
  await field(page, 'tick').check();
  await page.check('#sign-flatten');
  const facts = await describePdf((await save(page)).bytes);
  expect(facts.acroForm).toBe(false);
  expect(facts.pages[0]?.annotations).toBe(0);
  expect(facts.pages[0]?.text).toContain('Flat');
  // One Form XObject per widget, placed on its /Rect.
  const input = await describePdf(await readFixture('fields.pdf'));
  const rects = input.fields.flatMap((f) =>
    f.widgets.filter((w) => w.page === 0).map((w) => w.rect),
  );
  const boxes = facts.pages[0]?.forms.map((f) => f.box) ?? [];
  for (const box of boxes) expect(rects).toContainEqual(box);
});

async function readFixture(name: string) {
  const { readFile } = await import('node:fs/promises');
  return new Uint8Array(await readFile(fixture(name)));
}

test('explains dynamic XFA forms, and fills hybrid ones without their XFA part', async ({
  page,
}) => {
  await open(page);
  await openPdf(page, fixture('xfa-dynamic.pdf'), 1);
  await expect(page.locator('#sign-form-note')).toContainText('dynamic XFA form');
  await expect(page.locator('#sign-save')).toHaveCount(0);
  await expect(page.locator('#sign-add-signature')).toHaveCount(0);

  await openPdf(page, fixture('xfa-hybrid.pdf'), 1);
  await expect(page.locator('#sign-form-note')).toContainText('also has an XFA');
  await field(page, 'name').fill('Ada');
  const { bytes } = await save(page);
  await expect(page.locator('.sign-notices')).toContainText(
    'XFA (Adobe LiveCycle) version, which was removed',
  );
  const doc = await PDFDocument.load(bytes);
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
  expect(acro.get(PDFName.of('XFA'))).toBeUndefined();
  expect((doc.getForm().getField('name') as PDFTextField).getText()).toBe('Ada');
});

test('draws text in other scripts with Noto Sans, and as a picture when no font has it', async ({
  page,
}) => {
  const problems = await open(page);
  await openPdf(page, fixture('fields.pdf'), 2);
  await field(page, 'single').fill('Привет, Ελλάδα');
  await field(page, 'needed').fill('中文');
  const { bytes } = await save(page);
  await expect(page.locator('.sign-notices')).toContainText(
    '“Needed” has characters no font here can draw as text (中 文)',
  );
  await expect(page.locator('.sign-notices')).not.toContainText('“Single”');
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  expect((form.getField('single') as PDFTextField).getText()).toBe('Привет, Ελλάδα');
  expect((form.getField('needed') as PDFTextField).getText()).toBe('中文');
  const da = (name: string) =>
    (form.getField(name) as PDFTextField).acroField.dict.lookup(PDFName.of('DA'))?.toString() ?? '';
  expect(da('single')).toContain('/QTNoto');
  // Noto Sans is in the form's default resources, whole, so readers can draw later edits.
  const fonts = form.acroForm.dict
    .lookup(PDFName.of('DR'), PDFDict)
    .lookup(PDFName.of('Font'), PDFDict);
  const noto = fonts.lookup(PDFName.of('QTNoto'), PDFDict);
  expect(noto.lookup(PDFName.of('BaseFont'))?.toString()).toMatch(/^\/NotoSans/);
  expect(problems).toEqual([]);
});

test('draws, places, moves and resizes a signature with the mouse and the keyboard', async ({
  page,
}) => {
  const problems = await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  await drawSignature(page);
  await page.click('#sign-place');
  const item = placed(page).first();
  await expect(item).toBeFocused();
  const [x0, y0, w0, h0] = await viewOf(item);
  // Arrow keys move it by 1 point, 10 with Shift.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const [x, y] = await viewOf(item);
  expect(x).toBeCloseTo(x0 + 1, 5);
  expect(y).toBeCloseTo(y0 + 10, 5);
  // + makes it 10% larger around its center, keeping its proportions.
  await page.keyboard.press('+');
  const [, , w, h] = await viewOf(item);
  expect(w).toBeCloseTo(w0 * 1.1, 5);
  expect(w / h).toBeCloseTo(w0 / h0, 5);
  // Dragging moves it.
  const box = await item.boundingBox();
  if (!box) throw new Error('no box');
  const before = await viewOf(item);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 - 30, { steps: 5 });
  await page.mouse.up();
  const scale = await page
    .locator('.sign-page')
    .first()
    .evaluate((el) => el.getBoundingClientRect().width / 595.28);
  const after = await viewOf(item);
  expect(after[0]).toBeCloseTo(before[0] - 40 / scale, 0);
  expect(after[1]).toBeCloseTo(before[1] - 30 / scale, 0);
  // The bottom right handle resizes it from the top left corner.
  const handle = item.locator('.sign-handle-se');
  const hb = await handle.boundingBox();
  if (!hb) throw new Error('no handle');
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2 + 60, { steps: 5 });
  await page.mouse.up();
  const resized = await viewOf(item);
  expect(resized[0]).toBeCloseTo(after[0], 5);
  expect(resized[1]).toBeCloseTo(after[1], 5);
  expect(resized[2]).toBeGreaterThan(after[2]);
  expect(resized[2] / resized[3]).toBeCloseTo(after[2] / after[3], 5);
  // Page Down moves it to the next page; Delete removes it.
  await item.focus();
  await page.keyboard.press('PageDown');
  await expect(page.locator('.sign-page[data-page="1"] .sign-placed')).toHaveCount(1);
  await expect(page.locator('.sign-page[data-page="1"] .sign-placed')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(placed(page)).toHaveCount(0);
  await expect(page.locator('#sign-add-signature')).toBeFocused();
  expect(problems).toEqual([]);
});

test('drags the signature preview onto a page', async ({ page }) => {
  await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  await drawSignature(page);
  const target = page.locator('.sign-page[data-page="0"]');
  // The tools scroll on their own beside the pages, so both are on screen.
  await page.locator('#sign-preview').scrollIntoViewIfNeeded();
  const tb = await target.boundingBox();
  const pb = await page.locator('#sign-preview').boundingBox();
  if (!tb || !pb) throw new Error('no boxes');
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + 150, tb.y + 200, { steps: 8 });
  await page.mouse.up();
  const item = page.locator('.sign-page[data-page="0"] .sign-placed');
  await expect(item).toHaveCount(1);
  const [x, y, w, h] = await viewOf(item);
  const scale = tb.width / 595.28;
  expect(x + w / 2).toBeCloseTo(150 / scale, 0);
  expect(y + h / 2).toBeCloseTo(200 / scale, 0);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, isMobile: true });

  test('moves a placed signature with a finger', async ({ page }) => {
    await open(page);
    await openPdf(page, fixture('pages.pdf'), 5);
    await page.click('#sign-tab-type, [role="tab"]:has-text("Type")');
    await page.fill('#sign-name', 'Ada Lovelace');
    await expect(page.locator('#sign-preview img')).toBeVisible();
    await page.click('#sign-place');
    const item = placed(page).first();
    // Away from the edges of the screen, where dragging scrolls the page.
    await item.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = await viewOf(item);
    const box = await item.boundingBox();
    if (!box) throw new Error('no box');
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      points: { x: number; y: number }[],
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch('touchStart', [from]);
    for (let i = 1; i <= 5; i++)
      await touch('touchMove', [{ x: from.x - 6 * i, y: from.y - 4 * i }]);
    await touch('touchEnd', []);
    const after = await viewOf(item);
    expect(after[0]).toBeLessThan(before[0]);
    expect(after[1]).toBeLessThan(before[1]);
  });
});

test('places free text and today’s date as real text', async ({ page }) => {
  await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  await page.click('#sign-today');
  const today = await page.inputValue('#sign-text');
  expect(today).toBe(await page.evaluate(() => new Date().toLocaleDateString()));
  await page.fill('#sign-text-size', '14');
  await page.press('#sign-text-size', 'Enter');
  await page.click('#sign-place-text');
  const item = placed(page).first();
  await expect(item).toHaveAttribute('data-kind', 'text');
  const [, , , h] = await viewOf(item);
  expect(h).toBeCloseTo(14 * 1.15, 5);
  await page.fill('#sign-text', 'Ada Lovelace');
  await page.click('#sign-add-text');
  await expect(placed(page)).toHaveCount(2);
  const facts = await describePdf((await save(page)).bytes);
  expect(facts.pages[0]?.text).toEqual(['P1', today, 'Ada Lovelace']);
});

test('uploads a signature image and makes its white background transparent', async ({ page }) => {
  await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  await page.click('[role="tab"]:has-text("Image")');
  // A black bar on white.
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 100;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 200, 100);
    g.fillStyle = '#000';
    g.fillRect(50, 40, 100, 20);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b as Blob), 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.setInputFiles('#sign-file', {
    name: 'sig.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png),
  });
  const img = page.locator('#sign-preview img');
  await expect(img).toBeVisible();
  // Cropped to the bar, with 4 pixels of room on each side.
  await expect
    .poll(() => img.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]))
    .toEqual([108, 28]);
  await page.uncheck('#sign-knockout');
  await expect
    .poll(() => img.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]))
    .toEqual([200, 100]);
  await page.click('#sign-place');
  const facts = await describePdf((await save(page)).bytes);
  expect(facts.pages[0]?.images).toHaveLength(1);
});

test('places signatures where they show on rotated and cropped pages', async ({ page }) => {
  await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  await drawSignature(page);
  const A4 = [0, 0, 595.28, 841.89];
  const views = [A4, A4, A4, A4, [100, 150, 500, 650]] as const;
  const rotations = [0, 90, 180, 270, 0];
  for (let i = 0; i < 5; i++) {
    await page.selectOption('#sign-page-pick', String(i));
    await page.click('#sign-add-signature');
    await expect(page.locator(`.sign-page[data-page="${i}"] .sign-placed`)).toHaveCount(1);
  }
  const placedViews = [];
  for (let i = 0; i < 5; i++)
    placedViews.push(await viewOf(page.locator(`.sign-page[data-page="${i}"] .sign-placed`)));
  const facts = await describePdf((await save(page)).bytes);
  for (let i = 0; i < 5; i++) {
    const [vx, vy, w, h] = placedViews[i] as number[] as [number, number, number, number];
    const [x0, y0, x1, y1] = views[i] as readonly number[] as [number, number, number, number];
    // Where pdf.js shows a point (x, y) of the page, worked out by hand for each rotation.
    const expected = {
      0: [x0 + vx, y1 - vy - h, w, h],
      90: [x0 + vy, y0 + vx, h, w],
      180: [x1 - vx - w, y0 + vy, w, h],
      270: [x1 - vy - h, y1 - vx - w, h, w],
    }[rotations[i] as 0 | 90 | 180 | 270];
    const got = facts.pages[i]?.images[0] ?? [];
    expect(got).toHaveLength(4);
    got.forEach((v, k) => expect(v).toBeCloseTo(expected[k] as number, 1));
  }
});

test('remembers the signature style and ink, and never the name', async ({ page }) => {
  const problems = await open(page);
  await page.click('[role="tab"]:has-text("Type")');
  await page.fill('#sign-name', 'Ada');
  await page.selectOption('#sign-font', 'great-vibes');
  await expect(page.locator('#sign-preview img')).toBeVisible();
  await page.selectOption('#sign-ink', '#1d3d9e');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('quick-tools:pdf:sign')))
    .toBe(JSON.stringify({ font: 'great-vibes', ink: '#1d3d9e' }));
  await page.reload();
  await page.click('[role="tab"]:has-text("Type")');
  await expect(page.locator('#sign-font')).toHaveValue('great-vibes');
  await expect(page.locator('#sign-name')).toHaveValue('');
  // The legacy page saved a system font; it falls back to the default.
  await page.evaluate(() =>
    localStorage.setItem(
      'quick-tools:pdf:sign',
      JSON.stringify({ font: '"Snell Roundhand"', ink: '#1d3d9e' }),
    ),
  );
  await page.reload();
  await page.click('[role="tab"]:has-text("Type")');
  await expect(page.locator('#sign-font')).toHaveValue('dancing-script');
  await expect(page.locator('#sign-ink')).toHaveValue('#1d3d9e');
  expect(problems).toEqual([]);
});

test('says what it cannot open, and asks before dropping unsaved changes', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#sign-file-input', {
    name: 'note.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('hello'),
  });
  await expect(page.locator('.sign-notices')).toContainText('note.pdf: this is not a PDF.');
  await openPdf(page, fixture('fields.pdf'), 2);
  await field(page, 'single').fill('changed');
  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    void d.dismiss();
  });
  await page.setInputFiles('#sign-file-input', fixture('pages.pdf'));
  await expect.poll(() => asked).toContain('have not been saved');
  await expect(page.locator('.sign-page')).toHaveCount(2);
});

test('states that a placed signature is a picture', async ({ page }) => {
  await open(page);
  await expect(page.locator('#sign-disclaimer')).toHaveText(
    'This adds a picture of a signature. It is not a cryptographic digital signature.',
  );
});

test('links the license notices', async ({ page }) => {
  await open(page);
  for (const [name, start] of [
    ['Apache License 2.0', 'Apache License'],
    ['MIT, with the notices of the libraries it uses', 'License notices for the PDF writing'],
    ['SIL Open Font License 1.1', 'License notices for the fonts'],
  ] as const) {
    const href = await page.getByRole('link', { name }).getAttribute('href');
    const response = await page.request.get(new URL(href ?? '', page.url()).href);
    expect(response.status()).toBe(200);
    expect((await response.text()).trim().startsWith(start)).toBe(true);
  }
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no accessibility problems in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    let results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
    await openPdf(page, fixture('fields.pdf'), 2);
    await drawSignature(page);
    await page.click('#sign-place');
    await page.locator('.sign-slot[data-drawn]').first().waitFor();
    results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}

test('fits a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // The toolbar keeps the zoom menu, the page picker and the add buttons.
  for (const id of ['#sign-zoom-menu', '#sign-page-pick', '#sign-add-signature', '#sign-add-text'])
    await expect(page.locator(id)).toBeVisible();
  await expect(page.locator('#sign-zoom-in')).toBeHidden();
  const pageBox = await page.locator('.sign-page').first().boundingBox();
  expect(pageBox?.width ?? 0).toBeLessThanOrEqual(390);
  for (const id of ['#sign-open', '#sign-add-signature', '#sign-save', '#sign-place'])
    expect((await page.locator(id).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test.describe('phones', () => {
  test.use({ viewport: { width: 390, height: 664 } });

  test('show the open button and the first page in the first screen', async ({ page }) => {
    await open(page);
    const openBox = await page.locator('#sign-open').boundingBox();
    expect((openBox?.y ?? 9999) + (openBox?.height ?? 0)).toBeLessThanOrEqual(664);
    await page.setInputFiles('#sign-file-input', fixture('pages.pdf'));
    // Page 1 draws without scrolling.
    await expect(page.locator('.sign-page[data-page="0"] .sign-slot[data-drawn]')).toBeAttached();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const first = await page.locator('.sign-page[data-page="0"]').boundingBox();
    expect(first?.y ?? 9999).toBeLessThan(664);
    // The toolbar does not stick on phones, and its link leads to the signature tools, whose
    // heading is then fully on screen.
    expect(
      await page.locator('.sign-toolbar').evaluate((el) => getComputedStyle(el).position),
    ).toBe('static');
    await page.click('#sign-to-tools');
    const heading = page.locator('#sign-signature-heading');
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    const box = await heading.boundingBox();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  });
});

test('keeps ink, paper and form controls light in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  await openPdf(page, fixture('fields.pdf'), 2);
  const style = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const s = getComputedStyle(el);
      return { background: s.backgroundColor, scheme: s.colorScheme };
    });
  expect(await style('#sign-pad')).toEqual({ background: 'rgb(255, 255, 255)', scheme: 'light' });
  expect(await style('#sign-preview')).toEqual({
    background: 'rgb(255, 255, 255)',
    scheme: 'light',
  });
  expect(await style('.sign-page[data-page="0"]')).toEqual({
    background: 'rgb(255, 255, 255)',
    scheme: 'light',
  });
});

test('names fields in the list, groups radio buttons, and keeps focus with the keyboard', async ({
  page,
}) => {
  await open(page);
  await openPdf(page, fixture('fields.pdf'), 2);
  // Read as "Single, empty, text, page 1" (the names keep a space before each comma).
  await expect(
    page.getByRole('button', { name: /^Single\s*,\s*empty\s*,\s*text, page 1$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Needed\s*,\s*required\s*,\s*empty\s*,\s*text, page 1$/ }),
  ).toBeVisible();
  const names = await field(page, 'size').evaluateAll((list) =>
    list.map((el) => (el as HTMLInputElement).name),
  );
  expect(names).toHaveLength(2);
  expect(names[0]).toBeTruthy();
  expect(names[1]).toBe(names[0]);
  // Escape on a placed item leaves focus on its page.
  await drawSignature(page);
  await page.click('#sign-place');
  await expect(placed(page).first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sign-page[data-page="0"]')).toBeFocused();
  // The toolbar's Download saves too.
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#sign-download')]);
  expect(file.suggestedFilename()).toBe('fields-filled.pdf');
});

test('scrolls a page picked in the toolbar to just below it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await openPdf(page, fixture('pages.pdf'), 5);
  await page.selectOption('#sign-page-pick', '3');
  const target = page.locator('.sign-page[data-page="3"]');
  await expect
    .poll(async () => {
      const bar = await page.locator('.sign-toolbar').boundingBox();
      const top = await target.boundingBox();
      return (top?.y ?? 0) - ((bar?.y ?? 0) + (bar?.height ?? 0));
    })
    .toBeGreaterThanOrEqual(0);
  // The page number above the page is visible too.
  await expect(target.locator('.sign-page-number')).toBeInViewport();
});
