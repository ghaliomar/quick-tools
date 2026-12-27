import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { PDFDocument as CantooDocument } from '@cantoo/pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { goldenPath, readGoldenBytes, readGoldenJson } from './golden/files.ts';
import {
  arrangeCases,
  describePdf,
  pdfFacts,
  readZip,
  type ArrangeStep,
  type PdfRecord,
} from './golden/pdf.ts';

// The PDF Toolkit page (Arrange pages): opening files, selecting, moving pages with the mouse,
// the keyboard and touch, rotating, deleting, saving, splitting, image pages, messages for
// files it cannot use, saved options, a large file, accessibility and the narrow layout. The
// golden cases recorded from the legacy page run through the page too.

const fixture = (name: string) => goldenPath(`pdf/fixtures/${name}`);

/** Opens the page and collects console errors and uncaught exceptions. */
async function open(page: Page, path = 'pdf/') {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'PDF Toolkit' })).toBeVisible();
  return problems;
}

const cards = (page: Page) => page.locator('.pdf-grid .pdf-card');
const titles = (page: Page) =>
  cards(page).evaluateAll((list) => list.map((c) => c.getAttribute('title')));

/** Adds files and waits until their pages are listed and nothing is being read. */
async function add(page: Page, files: string[], pages: number) {
  await page.setInputFiles('#pdf-file', files);
  await expect(cards(page)).toHaveCount(pages);
  await expect(page.locator('.pdf-status')).toBeEmpty();
}

/** Selects exactly the pages at these positions (from 1). */
async function select(page: Page, positions: number[]) {
  await page.keyboard.press('Escape');
  for (const at of positions)
    await cards(page)
      .nth(at - 1)
      .click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(positions.length);
}

/** Clicks and returns the saved file: its name and bytes. */
async function download(page: Page, click: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download'), click()]);
  return {
    name: file.suggestedFilename(),
    bytes: new Uint8Array(await readFile(await file.path())),
  };
}

/** The saved file as a golden record: one PDF, or the PDFs of a ZIP. */
async function record(file: { name: string; bytes: Uint8Array }): Promise<PdfRecord> {
  if (!file.name.endsWith('.zip'))
    return { download: file.name, pdf: await describePdf(file.bytes) };
  const files = [];
  for (const entry of readZip(file.bytes))
    files.push({ name: entry.name, pdf: await describePdf(entry.bytes) });
  return { download: file.name, files };
}

const buttons: Record<Extract<ArrangeStep, { action: string }>['action'], string> = {
  rotateLeft: '#pdf-rotate-left',
  rotateRight: '#pdf-rotate-right',
  delete: '#pdf-delete',
  moveEarlier: '#pdf-earlier',
  moveLater: '#pdf-later',
  moveFirst: '#pdf-first',
  moveLast: '#pdf-last',
};

test.describe('golden cases from the legacy page', () => {
  for (const c of arrangeCases) {
    test(c.id, async ({ page }) => {
      const problems = await open(page);
      let total = 0;
      for (const name of c.files)
        total += name.endsWith('.pdf')
          ? (await describePdf(readGoldenBytes(`pdf/fixtures/${name}`))).pageCount
          : 1;
      await add(page, c.files.map(fixture), total);
      if (c.image) {
        await page.selectOption('#pdf-img-size', c.image.size);
        await page.setChecked('#pdf-img-margin', c.image.margin);
      }
      for (const step of c.steps) {
        if ('select' in step) await select(page, step.select);
        else await page.click(buttons[step.action]);
      }
      const golden = readGoldenJson<PdfRecord & { shown: string[] }>(`pdf/${c.id}.json`);
      expect(await titles(page)).toEqual(golden.shown);
      const out = c.output;
      let file;
      if ('save' in out)
        file = await download(page, () =>
          page.click(out.save === 'all' ? '#pdf-save-all' : '#pdf-save-selected'),
        );
      else {
        await page.selectOption('#pdf-split-mode', out.split);
        if (out.split === 'every') await page.fill('#pdf-every', String(out.pages));
        if (out.split === 'ranges') await page.fill('#pdf-ranges', out.ranges);
        file = await download(page, () => page.click('#pdf-split-run'));
      }
      const mine = await record(file);
      expect(mine.download).toBe(golden.download);
      if ('files' in golden && 'files' in mine)
        expect(mine.files.map((f) => f.name)).toEqual(golden.files.map((f) => f.name));
      expect(pdfFacts(mine)).toEqual(pdfFacts(golden));
      expect(problems).toEqual([]);
    });
  }
});

test('opens PDFs and images, lists files and removes a file', async ({ page }) => {
  const problems = await open(page);
  await add(page, [fixture('a.pdf'), fixture('b.pdf'), fixture('image.png')], 6);
  await expect(page.locator('.pdf-chips li')).toHaveText([
    /a\.pdf\s*3 pages/,
    /b\.pdf\s*2 pages/,
    /image\.png\s*image/,
  ]);
  await expect(page.locator('.pdf-count-full')).toHaveText('6 pages');
  // Previews are drawn.
  await expect(page.locator('.pdf-thumb canvas')).toHaveCount(6);
  await expect(page.locator('#pdf-name')).toHaveAttribute('placeholder', 'combined');
  await page.getByRole('button', { name: 'Remove the pages of b.pdf' }).click();
  await expect(cards(page)).toHaveCount(4);
  await page.click('#pdf-undo');
  await expect(cards(page)).toHaveCount(6);
  expect(problems).toEqual([]);
});

test('selects with click, Shift and Ctrl, and rotates and deletes from a page', async ({
  page,
}) => {
  await open(page);
  await add(page, [fixture('a.pdf'), fixture('b.pdf')], 5);
  await cards(page).nth(1).click();
  await cards(page)
    .nth(3)
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(3);
  await cards(page)
    .nth(2)
    .click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(2);
  await expect(page.locator('.pdf-count-full')).toHaveText('5 pages · 2 selected');
  // The page's own buttons.
  await cards(page).nth(0).hover();
  await cards(page).nth(0).locator('[data-act="right"]').click();
  expect((await titles(page))[0]).toBe('a.pdf · p. 1 · rotated 90°');
  await cards(page).nth(4).hover();
  await cards(page).nth(4).locator('[data-act="delete"]').click();
  await expect(cards(page)).toHaveCount(4);
  await expect(page.locator('.ui-toast')).toContainText('Page deleted.');
  // A click on the empty part of the list clears the selection.
  await page.locator('.pdf-workspace').click({ position: { x: 5, y: 310 } });
  await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(0);
});

test('moves pages by dragging with the mouse', async ({ page }) => {
  await open(page);
  await add(page, [fixture('a.pdf'), fixture('b.pdf')], 5);
  // Page 5 dropped on the left half of page 1 goes first.
  const target = await cards(page).nth(0).boundingBox();
  if (!target) throw new Error('no card');
  await cards(page)
    .nth(4)
    .dragTo(cards(page).nth(0), { targetPosition: { x: 10, y: target.height / 2 } });
  expect(await titles(page)).toEqual([
    'b.pdf · p. 2',
    'a.pdf · p. 1',
    'a.pdf · p. 2',
    'a.pdf · p. 3',
    'b.pdf · p. 1',
  ]);
  // Two selected pages dragged after the last page keep their order.
  await select(page, [1, 2]);
  const last = await cards(page).nth(4).boundingBox();
  if (!last) throw new Error('no card');
  await cards(page)
    .nth(1)
    .dragTo(cards(page).nth(4), { targetPosition: { x: last.width - 10, y: last.height / 2 } });
  expect(await titles(page)).toEqual([
    'a.pdf · p. 2',
    'a.pdf · p. 3',
    'b.pdf · p. 1',
    'b.pdf · p. 2',
    'a.pdf · p. 1',
  ]);
  await expect(page.locator('.pdf-drop-before, .pdf-drop-after')).toHaveCount(0);
});

test('works from the keyboard', async ({ page }) => {
  await open(page);
  await add(page, [fixture('a.pdf'), fixture('b.pdf')], 5);
  // The list is one tab stop.
  await expect(page.locator('.pdf-card[tabindex="0"]')).toHaveCount(1);
  await cards(page).nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards(page).nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(cards(page).nth(4)).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await expect(cards(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  // Alt and an arrow move the page; screen readers hear where it went.
  await page.keyboard.press('Alt+ArrowRight');
  expect((await titles(page))[1]).toBe('a.pdf · p. 1');
  await expect(cards(page).nth(1)).toBeFocused();
  await expect(page.locator('.pdf-main .ui-visually-hidden[aria-live]')).toHaveText(
    'Moved to position 2 of 5.',
  );
  await page.keyboard.press('Alt+ArrowLeft');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.ui-toast')).toHaveText('Already at the start.');
  // R rotates, Shift+R back, Delete removes, Ctrl+Z undoes.
  await page.keyboard.press('r');
  expect((await titles(page))[0]).toBe('a.pdf · p. 1 · rotated 90°');
  await page.keyboard.press('Shift+R');
  expect((await titles(page))[0]).toBe('a.pdf · p. 1');
  await page.keyboard.press('Delete');
  await expect(cards(page)).toHaveCount(4);
  await expect(cards(page).nth(0)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cards(page)).toHaveCount(5);
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(5);
  await page.keyboard.press('Escape');
  await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(0);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, isMobile: true });

  test('press and hold picks a page up, lifting drops it', async ({ page }) => {
    await open(page);
    await add(page, [fixture('a.pdf'), fixture('b.pdf')], 5);
    const cdp = await page.context().newCDPSession(page);
    const centre = async (i: number) => {
      const box = await cards(page).nth(i).boundingBox();
      if (!box) throw new Error('no card');
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
    };
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      points: { x: number; y: number }[],
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    // Page 3 picked up and dropped on the left half of page 1.
    const from = await centre(2);
    const to = await centre(0);
    await touch('touchStart', [from]);
    await page.waitForTimeout(600);
    await expect(page.locator('.pdf-ghost')).toHaveCount(1);
    for (let k = 1; k <= 8; k++) {
      await touch('touchMove', [
        {
          x: from.x + ((to.box.x + 12 - from.x) * k) / 8,
          y: from.y + ((to.y - from.y) * k) / 8,
        },
      ]);
    }
    await expect(page.locator('.pdf-drop-before')).toHaveCount(1);
    await touch('touchEnd', []);
    await expect(page.locator('.pdf-ghost')).toHaveCount(0);
    expect(await titles(page)).toEqual([
      'a.pdf · p. 3',
      'a.pdf · p. 1',
      'a.pdf · p. 2',
      'b.pdf · p. 1',
      'b.pdf · p. 2',
    ]);
    // A press that moves at once is a scroll, not a pickup.
    const start = await centre(1);
    await touch('touchStart', [start]);
    await touch('touchMove', [{ x: start.x, y: start.y - 40 }]);
    await page.waitForTimeout(600);
    await touch('touchEnd', []);
    await expect(page.locator('.pdf-ghost')).toHaveCount(0);
    expect((await titles(page))[1]).toBe('a.pdf · p. 1');
  });
});

test('saves the selected pages and splits into a ZIP with the same names', async ({ page }) => {
  await open(page);
  await add(page, [fixture('a.pdf')], 3);
  await select(page, [3, 1]);
  const selection = await download(page, () => page.click('#pdf-save-selected'));
  expect(selection.name).toBe('a-selection.pdf');
  expect((await describePdf(selection.bytes)).pages.map((p) => p.text)).toEqual([['A1'], ['A3']]);
  await page.fill('#pdf-name', 'report.pdf');
  await page.selectOption('#pdf-split-mode', 'ranges');
  await page.fill('#pdf-ranges', '3, 1-2, 3');
  await expect(page.locator('.pdf-split-info')).toHaveText('Makes 3 files.');
  const zip = await download(page, () => page.click('#pdf-split-run'));
  expect(zip.name).toBe('report-split.zip');
  expect(readZip(zip.bytes).map((e) => e.name)).toEqual([
    'report-p3.pdf',
    'report-p1-2.pdf',
    'report-p3 (2).pdf',
  ]);
  // Ranges that do not fit, and an empty number of pages, are errors.
  await page.fill('#pdf-ranges', '2-9');
  await expect(page.locator('#pdf-ranges-error')).toHaveText(
    'There are only 3 pages, so “2-9” does not fit.',
  );
  await expect(page.locator('#pdf-split-run')).toBeDisabled();
  await page.selectOption('#pdf-split-mode', 'every');
  await page.fill('#pdf-every', '');
  await expect(page.locator('#pdf-every-error')).toHaveText(
    'Enter how many pages go in each file.',
  );
});

test('explains files it cannot use', async ({ page }) => {
  const problems = await open(page);
  const plain = await CantooDocument.create();
  plain.addPage();
  const locked = await CantooDocument.load(await plain.save());
  await locked.encrypt({ userPassword: 'secret', ownerPassword: 'owner' });
  const restricted = await CantooDocument.load(await plain.save());
  await restricted.encrypt({
    userPassword: '',
    ownerPassword: 'owner',
    permissions: { modifying: false },
  });
  await page.setInputFiles('#pdf-file', [
    { name: 'locked.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await locked.save()) },
    {
      name: 'restricted.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await restricted.save()),
    },
    { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nnothing') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
  ]);
  const notices = page.locator('.pdf-notices li');
  await expect(notices).toHaveCount(4);
  await expect(notices.nth(0)).toContainText('locked.pdf: this PDF needs a password to open');
  await expect(notices.nth(1)).toContainText('restricted.pdf: this PDF is encrypted to restrict');
  await expect(notices.nth(2)).toContainText('broken.pdf: ');
  await expect(notices.nth(3)).toContainText(
    'notes.txt: not a PDF or an image this browser can read.',
  );
  await expect(cards(page)).toHaveCount(0);
  await notices.nth(0).getByRole('button', { name: 'Dismiss' }).click();
  await expect(notices).toHaveCount(3);
  // pdf.js reports what it cannot read as warnings; nothing is an error.
  expect(problems).toEqual([]);
});

test('keeps the split and image options', async ({ page }) => {
  await open(page);
  await page.selectOption('#pdf-split-mode', 'every');
  await page.fill('#pdf-every', '4');
  await page.selectOption('#pdf-img-size', 'image');
  await page.setChecked('#pdf-img-margin', false);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('quick-tools:pdf')))
    .toBe('{"splitMode":"every","everyN":"4","ranges":"","imgSize":"image","imgMargin":false}');
  await page.reload();
  await expect(page.locator('#pdf-split-mode')).toHaveValue('every');
  await expect(page.locator('#pdf-every')).toHaveValue('4');
  await expect(page.locator('#pdf-img-size')).toHaveValue('image');
  await expect(page.locator('#pdf-img-margin')).not.toBeChecked();
});

test('many open PDFs share one pdf.js worker and few renderer workers', async ({ page }) => {
  // Counts the workers the page starts and those still running.
  await page.addInitScript(() => {
    const counts = { started: [] as string[], live: 0 };
    (window as unknown as { __workers: typeof counts }).__workers = counts;
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        counts.started.push(String(url));
        counts.live++;
      }
      override terminate() {
        counts.live--;
        super.terminate();
      }
    };
  });
  const problems = await open(page);
  const files = [];
  for (let i = 1; i <= 12; i++) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let k = 0; k < 2; k++)
      doc.addPage([300, 400]).drawText(`F${i}P${k}`, { x: 20, y: 350, font });
    files.push({
      name: `f${i}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(await doc.save()),
    });
  }
  await page.setInputFiles('#pdf-file', files);
  await expect(cards(page)).toHaveCount(24);
  await expect(page.locator('.pdf-status')).toBeEmpty();
  await page.mouse.wheel(0, 5000);
  await expect(page.locator('.pdf-thumb canvas')).toHaveCount(24);
  const counts = await page.evaluate(
    () => (window as unknown as { __workers: { started: string[]; live: number } }).__workers,
  );
  expect(counts.started.filter((url) => url.includes('pdf.worker'))).toHaveLength(1);
  expect(counts.started.filter((url) => url.includes('writer.worker'))).toHaveLength(1);
  // The pdf.js worker, the writer and at most three renderer workers.
  expect(counts.live).toBeLessThanOrEqual(5);
  expect(problems).toEqual([]);
});

test('asks for a reload when code from the old version is gone', async ({ page }) => {
  await page.route(/\/assets\/client-[^/]*\.js$/, (route) => route.abort());
  await open(page);
  await page.setInputFiles('#pdf-file', [fixture('a.pdf'), fixture('b.pdf')]);
  await expect(page.locator('.pdf-notices li')).toHaveText([
    /^The page was updated; reload it to continue\./,
  ]);
  await expect(cards(page)).toHaveCount(0);
});

test('a writer worker that cannot start is replaced on the next try', async ({ page }) => {
  // The first request for the worker script fails, as after a new deploy; later ones work.
  let blocked = 0;
  await page.route(/\/assets\/writer\.worker-[^/]*\.js$/, (route) =>
    blocked++ ? route.continue() : route.abort(),
  );
  await open(page);
  await page.setInputFiles('#pdf-file', fixture('a.pdf'));
  const notices = page.locator('.pdf-notices li');
  await expect(notices).toHaveText([/^The page was updated; reload it to continue\./]);
  await expect(cards(page)).toHaveCount(0);
  // The next file starts a new worker, and the notice goes once it loads.
  await add(page, [fixture('b.pdf')], 2);
  await expect(notices).toHaveCount(0);
  expect(blocked).toBe(2);
  const saved = await download(page, () => page.click('#pdf-save-all'));
  expect((await describePdf(saved.bytes)).pageCount).toBe(2);
});

test('says when the writer stops after it started', async ({ page }) => {
  // Keeps the writer worker, so the test can report an error from it.
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (String(url).includes('writer.worker'))
          (window as unknown as { __writer: Worker }).__writer = this;
      }
    };
  });
  await open(page);
  await add(page, [fixture('a.pdf')], 3);
  await page.evaluate(() =>
    (window as unknown as { __writer: Worker }).__writer.dispatchEvent(
      new ErrorEvent('error', { message: 'stopped' }),
    ),
  );
  const notices = page.locator('.pdf-notices li');
  await page.click('#pdf-save-all');
  await expect(notices).toHaveText([/^The PDF writer stopped; reload the page\./]);
  // Its files are gone with it, so the page does not start another writer.
  await page.setInputFiles('#pdf-file', fixture('b.pdf'));
  await expect(page.locator('.pdf-status')).toBeEmpty();
  await expect(notices).toHaveText([/^The PDF writer stopped; reload the page\./]);
  await expect(cards(page)).toHaveCount(3);
});

test('links the license notices', async ({ page }) => {
  await open(page);
  for (const [name, start] of [
    ['Apache License 2.0', 'Apache License'],
    ['MIT, with the notices of the libraries it uses', 'License notices for the PDF writing'],
  ] as const) {
    const href = await page.getByRole('link', { name }).getAttribute('href');
    const response = await page.request.get(new URL(href ?? '', page.url()).href);
    expect(response.status()).toBe(200);
    expect((await response.text()).trim().startsWith(start)).toBe(true);
  }
  await page.goto('pdf/sign/');
  for (const name of ['Apache-2.0', 'MIT']) {
    const href = await page
      .locator('#fFoot')
      .getByRole('link', { name, exact: true })
      .getAttribute('href');
    expect(href).toMatch(/\/assets\/LICENSE-/);
    expect((await page.request.get(new URL(href ?? '', page.url()).href)).status()).toBe(200);
  }
  await expect(page.locator('main')).toHaveCount(1);
});

test('pdf/#sign opens Fill & sign, which works on its own page', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('pdf/#sign');
  await expect(page).toHaveURL(/\/pdf\/sign\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF Toolkit: Fill & sign');
  await page.locator('#app[data-ready]').waitFor();
  await page.setInputFiles('#fFile', fixture('form.pdf'));
  await expect(page.locator('#fCount')).toHaveText('2 pages');
  await expect(page.locator('[data-field="name"]')).toBeVisible();
  await page.getByRole('link', { name: /arrange pages/ }).click();
  await expect(page).toHaveURL(/\/pdf\/$/);
  expect(problems).toEqual([]);
});

test('a large file opens quickly and the page stays responsive', async ({ page }) => {
  test.setTimeout(60_000);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 400; i++) {
    const p = doc.addPage([595, 842]);
    for (let line = 0; line < 40; line++)
      p.drawText(`Page ${i}, line ${line}: the quick brown fox jumps over the lazy dog`, {
        x: 40,
        y: 800 - line * 19,
        size: 11,
        font,
      });
  }
  const bytes = Buffer.from(await doc.save());
  const problems = await open(page);
  // The longest gap between timer ticks while the file is read and previews are drawn.
  await page.evaluate(() => {
    const w = window as unknown as { __gap: number };
    w.__gap = 0;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      w.__gap = Math.max(w.__gap, now - last);
      last = now;
      setTimeout(tick, 10);
    };
    setTimeout(tick, 10);
  });
  await page.setInputFiles('#pdf-file', {
    name: 'big.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await expect(cards(page)).toHaveCount(400, { timeout: 15_000 });
  await expect(page.locator('.pdf-thumb canvas').first()).toBeVisible();
  // Previews are drawn only near the screen.
  expect(await page.locator('.pdf-thumb canvas').count()).toBeLessThan(100);
  await page.mouse.wheel(0, 20_000);
  await page.waitForTimeout(1500);
  const gap = await page.evaluate(() => (window as unknown as { __gap: number }).__gap);
  expect(gap).toBeLessThan(500);
  await cards(page).nth(399).click();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.locator('.pdf-count-full')).toHaveText('400 pages · 400 selected');
  expect(problems).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no accessibility violations in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    let results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
    await add(page, [fixture('a.pdf'), fixture('image.png')], 4);
    await cards(page).nth(1).click();
    await page.selectOption('#pdf-split-mode', 'ranges');
    await page.fill('#pdf-ranges', 'x');
    results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}

test('fits a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = await open(page);
  await add(page, [fixture('a.pdf'), fixture('b.pdf')], 5);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // Two pages to a row, the short label on the Add button, and the toolbar stays at the top.
  const first = await cards(page).nth(0).boundingBox();
  const second = await cards(page).nth(1).boundingBox();
  expect(second?.y).toBe(first?.y);
  await expect(page.locator('#pdf-add')).toHaveText('Add', { useInnerText: true });
  await page.mouse.wheel(0, 600);
  await expect
    .poll(async () => (await page.locator('.pdf-toolbar').boundingBox())?.y)
    .toBeLessThanOrEqual(1);
  // Every control is at least 44 px tall.
  for (const id of ['#pdf-add', '#pdf-delete', '#pdf-save-all', '#pdf-split-mode']) {
    expect((await page.locator(id).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  expect(problems).toEqual([]);
});
