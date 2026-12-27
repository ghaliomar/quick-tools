import AxeBuilder from '@axe-core/playwright';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describePdf } from './golden/pdf.ts';
import {
  errorRate,
  fixture,
  imageFile,
  maxErrorRate,
  mixedLines,
  mixedLinesImage,
  mixedPdf,
  mixedText,
  normalize,
  paragraphs,
  scannedPdf,
  skewedImage,
  skewedParagraph,
  skewedPhoto,
  watermarkPdf,
  type FixtureLang,
} from './ocr/fixtures.ts';

// The OCR page: images opened, pasted and dropped, PDFs with page ranges, the three languages
// against known-answer fixtures (character error rate), right-to-left text, the searchable PDF
// read back with pdf.js, skipping pages that have text, Cancel, saved settings, requests (none
// may go to another host), accessibility and the narrow layout.

test.describe.configure({ mode: 'parallel' });
// Recognition takes a few seconds a page, more on slow machines.
test.setTimeout(120_000);

interface Opened {
  problems: string[];
  /** Paths requested from this site, in order. */
  requests: string[];
}

/** Opens the page, blocks and records requests to other hosts, and collects console errors. */
async function open(page: Page): Promise<Opened> {
  const problems: string[] = [];
  const requests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.hostname !== '127.0.0.1') {
      problems.push(`request to another host: ${url.href}`);
      return route.abort();
    }
    requests.push(url.pathname);
    return route.continue();
  });
  const response = await page.goto('ocr/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'OCR' })).toBeVisible();
  return { problems, requests };
}

const langBox = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });

/** Ticks exactly these languages. */
async function chooseLangs(page: Page, names: string[]) {
  for (const name of ['English', 'French', 'Arabic']) {
    const box = langBox(page, name);
    if ((await box.isChecked()) !== names.includes(name)) await box.click();
  }
}

/** Presses Recognize and waits until the run is over. */
async function recognize(page: Page) {
  await page.locator('#ocr-run').click();
  await expect(page.locator('#ocr-cancel')).toBeVisible();
  await expect(page.locator('#ocr-cancel')).toBeHidden({ timeout: 100_000 });
  await expect(page.locator('.ocr-status')).toHaveText(/^Recognized/);
}

/** The text of each page in the text box, as lines joined with line breaks. */
async function pageTexts(page: Page): Promise<string[]> {
  return page
    .locator('.ocr-text-page')
    .evaluateAll((pages) =>
      pages.map((p) =>
        [...p.querySelectorAll('.ocr-line')].map((x) => x.textContent ?? '').join('\n'),
      ),
    );
}

/** Clicks and returns the saved file's name and bytes. */
async function download(page: Page, click: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = await file.path();
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile(path)) };
}

/** Text items pdf.js finds on each page, with their position in the page's own coordinates. */
async function pdfText(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), useWorkerFetch: false }).promise;
  const pages: { text: string; items: { str: string; x: number; y: number }[] }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    const items = content.items
      .filter((i) => 'str' in i && i.str.trim())
      .map((i) => {
        const item = i as { str: string; transform: number[] };
        return { str: item.str, x: item.transform[4] ?? 0, y: item.transform[5] ?? 0 };
      });
    pages.push({ text: items.map((i) => i.str).join(' '), items });
  }
  await doc.loadingTask.destroy();
  return pages;
}

const bidiMarks = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

test('recognizes a pasted English image with no request to another host', async ({ page }) => {
  const { problems, requests } = await open(page);
  // Nothing loads before a file is opened.
  expect(requests.some((p) => p.includes('/ocr/lang/'))).toBe(false);
  await chooseLangs(page, ['English']);
  const png = await readFile(fixture(imageFile('eng')));
  await page.evaluate(
    (data) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(data)], 'eng.png', { type: 'image/png' }));
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer }));
    },
    [...png],
  );
  await expect(page.locator('.ocr-source')).toHaveText('eng.png');
  const started = Date.now();
  await recognize(page);
  const seconds = (Date.now() - started) / 1000;
  const [text = ''] = await pageTexts(page);
  const rate = errorRate(text, paragraphs.eng);
  console.log(`English image: error rate ${(rate * 100).toFixed(2)}%, ${seconds.toFixed(1)} s`);
  expect(rate).toBeLessThanOrEqual(maxErrorRate.eng);
  await expect(page.locator('.ocr-text').getByText(/Mean confidence/)).toHaveCount(0);
  await expect(page.getByText(/^Mean confidence \d+%\.$/)).toBeVisible();
  expect(requests).toContain('/quick-tools/ocr/lang/eng.traineddata.gz');
  expect(requests.some((p) => /tesseract-core-.*lstm.*\.wasm$/.test(p))).toBe(true);

  // Copy and Download give the same text, named after the image.
  const saved = await download(page, () => page.locator('#ocr-download').click());
  expect(saved.name).toBe('eng.txt');
  expect(new TextDecoder().decode(saved.bytes)).toBe(`${text}\n`);

  // The Pages tab shows the image with a box per word.
  await page.getByRole('tab', { name: 'Pages' }).click();
  await expect(page.locator('.ocr-page img')).toBeVisible();
  expect(await page.locator('.ocr-box').count()).toBeGreaterThan(25);
  await expect(page.locator('.ui-preview-caption')).toHaveText(/^eng\.png, \d+% mean confidence$/);
  expect(problems).toEqual([]);
});

for (const [lang, name] of [
  ['fra', 'French'],
  ['ara', 'Arabic'],
] as const) {
  test(`loads ${name} from the site and recognizes it`, async ({ page }) => {
    const { problems, requests } = await open(page);
    await chooseLangs(page, [name]);
    await page.locator('input[type=file]').setInputFiles(fixture(imageFile(lang)));
    await recognize(page);
    expect(requests).toContain(`/quick-tools/ocr/lang/${lang}.traineddata.gz`);
    expect(requests).not.toContain('/quick-tools/ocr/lang/eng.traineddata.gz');
    const [text = ''] = await pageTexts(page);
    const rate = errorRate(text, paragraphs[lang as FixtureLang]);
    console.log(`${name} image: error rate ${(rate * 100).toFixed(2)}%`);
    expect(rate).toBeLessThanOrEqual(maxErrorRate[lang as FixtureLang]);
    const saved = await download(page, () => page.locator('#ocr-download').click());
    const file = new TextDecoder().decode(saved.bytes);
    expect(file).toBe(`${text}\n`);
    expect(file).not.toMatch(bidiMarks);
    // Each line is its own paragraph: Arabic reads right to left, French left to right.
    const directions = await page
      .locator('.ocr-text .ocr-line')
      .evaluateAll((list) => list.map((p) => getComputedStyle(p).direction));
    expect(directions.length).toBeGreaterThan(0);
    expect(new Set(directions)).toEqual(new Set([lang === 'ara' ? 'rtl' : 'ltr']));
    expect(problems).toEqual([]);
  });
}

test('saves a searchable PDF of a scanned PDF that keeps the original pages', async ({ page }) => {
  const { problems } = await open(page);
  await chooseLangs(page, ['English', 'Arabic']);
  await page.locator('input[type=file]').setInputFiles(fixture(scannedPdf));
  await expect(page.locator('.ocr-source')).toHaveText('scanned.pdf, 2 pages');
  await recognize(page);
  const texts = await pageTexts(page);
  expect(texts).toHaveLength(2);
  const [eng = '', ara = ''] = texts;
  const rates = [errorRate(eng, paragraphs.eng), errorRate(ara, paragraphs.ara)];
  console.log(
    `Scanned PDF: error rates ${rates.map((r) => `${(r * 100).toFixed(2)}%`).join(', ')}`,
  );
  expect(rates[0]).toBeLessThanOrEqual(maxErrorRate.eng);
  expect(rates[1]).toBeLessThanOrEqual(maxErrorRate.ara);
  await expect(page.locator('.ocr-marker')).toHaveText([
    /^--- Page 1 --- \d+%$/,
    /^--- Page 2 --- \d+%$/,
  ]);

  const saved = await download(page, () => page.locator('#ocr-save-pdf').click());
  expect(saved.name).toBe('scanned-ocr.pdf');
  const original = new Uint8Array(await readFile(fixture(scannedPdf)));

  // The pages, their images and their content stay as they were; each page draws one more
  // form, the text layer, which holds text but no paths.
  // describePdf does not read the CropBox, so it is compared on its own.
  const crops = async (bytes: Uint8Array) =>
    (await PDFDocument.load(bytes)).getPages().map((p) => p.getCropBox());
  expect(await crops(saved.bytes)).toEqual(await crops(original));
  const before = await describePdf(original);
  const after = await describePdf(saved.bytes);
  expect(after.pageCount).toBe(2);
  after.pages.forEach((p, i) => {
    const old = before.pages[i];
    expect(p.mediaBox).toEqual(old?.mediaBox);
    expect(p.rotation).toBe(old?.rotation);
    expect(p.images).toEqual(old?.images);
    expect(p.forms).toHaveLength(1);
    expect(p.forms[0]?.paths).toBe(0);
    expect(p.forms[0]?.text).toBeGreaterThan(0);
  });

  // pdf.js reads the recognized text back from the saved file and finds it where the
  // paragraphs are on each page, every Arabic word in logical order.
  const read = await pdfText(saved.bytes);
  expect(errorRate(read[0]?.text ?? '', eng)).toBeLessThanOrEqual(0.02);
  // Page 1: the paragraph is in the top half of the CropBox [20 25 400 570].
  for (const item of read[0]?.items ?? []) {
    expect(item.x).toBeGreaterThanOrEqual(20);
    expect(item.x).toBeLessThanOrEqual(400);
    expect(item.y).toBeGreaterThan(25 + 545 / 2);
  }
  // Page 2 is landscape with /Rotate 90: the top of the page as shown is its own left side,
  // and a shown line runs along its y. Read from the top line down, each line from the right.
  const items = read[1]?.items ?? [];
  for (const item of items) {
    expect(item.x).toBeLessThan(595 / 2);
    expect(item.y).toBeGreaterThanOrEqual(0);
    expect(item.y).toBeLessThanOrEqual(420);
  }
  const lines = new Map<number, typeof items>();
  for (const item of items) {
    const key = Math.round(item.x / 4);
    lines.set(key, [...(lines.get(key) ?? []), item]);
  }
  const arabic = [...lines.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) =>
      list
        .sort((a, b) => b.y - a.y)
        .map((i) => i.str.trim())
        .join(' '),
    )
    .join('\n');
  expect(errorRate(arabic, ara)).toBeLessThanOrEqual(0.02);
  expect(arabic.split(/\s+/).slice(0, 3)).toEqual(['تعلم', 'اللغة', 'العربية']);
  expect(problems).toEqual([]);
});

test('takes the text of pages that have it and recognizes a page range', async ({ page }) => {
  const { problems } = await open(page);
  await page.locator('input[type=file]').setInputFiles(fixture(mixedPdf));
  await page.getByRole('checkbox', { name: 'Skip pages that already have text' }).check();
  await recognize(page);
  const [first = '', second = ''] = await pageTexts(page);
  expect(normalize(first)).toBe(mixedText);
  expect(errorRate(second, paragraphs.eng)).toBeLessThanOrEqual(maxErrorRate.eng);
  await expect(page.locator('.ocr-notes')).toContainText('Page 1: This page already has text');
  const saved = await download(page, () => page.locator('#ocr-save-pdf').click());
  const after = await describePdf(saved.bytes);
  expect(after.pages[0]?.forms).toHaveLength(0);
  expect(normalize(after.pages[0]?.text.join(' ') ?? '')).toBe(mixedText);
  expect(after.pages[1]?.forms).toHaveLength(1);

  // A range of one page gives that page's text alone, without markers.
  await page.getByLabel('Pages', { exact: true }).fill('2');
  await page.getByRole('checkbox', { name: 'Skip pages that already have text' }).uncheck();
  await recognize(page);
  await expect(page.locator('.ocr-marker')).toHaveCount(0);
  expect(errorRate((await pageTexts(page))[0] ?? '', paragraphs.eng)).toBeLessThanOrEqual(
    maxErrorRate.eng,
  );
  await page.getByLabel('Pages', { exact: true }).fill('3');
  await expect(page.getByText('There are only 2 pages, so “3” does not fit.')).toBeVisible();
  await expect(page.locator('#ocr-run')).toBeDisabled();

  // The settings are kept.
  const saved2 = await page.evaluate(() => localStorage.getItem('quick-tools:ocr'));
  expect(JSON.parse(saved2 ?? '{}')).toEqual({
    langs: ['eng'],
    layout: 'auto',
    autoRotate: true,
    skipText: false,
  });
  expect(problems).toEqual([]);
});

test('Cancel stops the run and keeps the pages done', async ({ page }) => {
  const { problems } = await open(page);
  await chooseLangs(page, ['English', 'Arabic']);
  await page.locator('input[type=file]').setInputFiles(fixture(scannedPdf));
  await page.locator('#ocr-run').click();
  await page.locator('#ocr-cancel').click();
  await expect(page.locator('#ocr-cancel')).toBeHidden();
  await expect(page.locator('.ocr-status')).toHaveText(/^Stopped after [01] of 2 pages\.$/);
  await expect(page.locator('#ocr-run')).toBeEnabled();
  // A new run starts new workers and finishes.
  await recognize(page);
  expect(await pageTexts(page)).toHaveLength(2);
  expect(problems).toEqual([]);
});

test('refuses files it cannot use', async ({ page }) => {
  const { problems } = await open(page);
  await page
    .locator('input[type=file]')
    .setInputFiles([fixture(scannedPdf), fixture(imageFile('eng'))]);
  await expect(page.locator('.ocr-message')).toHaveText('Open one PDF, or one or more images.');
  await page.locator('input[type=file]').setInputFiles({
    name: 'broken.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await recognize(page);
  await expect(page.locator('.ocr-notes')).toContainText(
    'broken.png: This file could not be read as an image.',
  );
  await chooseLangs(page, []);
  await expect(page.getByText('Choose at least one language.')).toBeVisible();
  await expect(page.locator('#ocr-run')).toBeDisabled();
  expect(problems).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no accessibility violations in ${scheme} mode, with results shown`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { problems } = await open(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await chooseLangs(page, ['Arabic']);
    await page.locator('input[type=file]').setInputFiles(fixture(imageFile('ara')));
    await recognize(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('tab', { name: 'Pages' }).click();
    await expect(page.locator('.ocr-page img')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('fits a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { problems } = await open(page);
  await page.locator('input[type=file]').setInputFiles(fixture(imageFile('fra')));
  await chooseLangs(page, ['French']);
  await recognize(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  for (const id of ['#ocr-run', '#ocr-copy', '#ocr-download', '#ocr-save-pdf']) {
    const box = await page.locator(id).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  expect(problems).toEqual([]);
});

for (const [name, file] of [
  ['skewed scan', skewedImage],
  ['skewed photo', skewedPhoto],
] as const) {
  test(`reads every line of a ${name} with the automatic layout`, async ({ page }) => {
    const { problems } = await open(page);
    await page.locator('input[type=file]').setInputFiles(fixture(file));
    await recognize(page);
    const [text = ''] = await pageTexts(page);
    const rate = errorRate(text, skewedParagraph);
    console.log(`${name}: error rate ${(rate * 100).toFixed(2)}%`);
    expect(rate).toBeLessThanOrEqual(0.03);
    expect(problems).toEqual([]);
  });
}

test('says when a page has no text', async ({ page }) => {
  const { problems } = await open(page);
  const blank = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 800, 600);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b as Blob)));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: Buffer.from(blank) });
  await recognize(page);
  await expect(page.locator('.ocr-notes')).toHaveText('blank.png: No text was found on this page.');
  expect(problems).toEqual([]);
});

test('reads a page of English and Arabic lines, each in its direction', async ({ page }) => {
  const { problems } = await open(page);
  await chooseLangs(page, ['English', 'Arabic']);
  await page.locator('input[type=file]').setInputFiles(fixture(mixedLinesImage));
  await recognize(page);
  const [text = ''] = await pageTexts(page);
  const rate = errorRate(text, mixedLines.join('\n'));
  console.log(`Mixed English and Arabic: error rate ${(rate * 100).toFixed(2)}%`);
  expect(rate).toBeLessThanOrEqual(0.05);
  const lines = await page.locator('.ocr-text .ocr-line').evaluateAll((list) =>
    list.map((l) => ({
      text: l.textContent ?? '',
      dir: getComputedStyle(l).direction,
      lang: l.getAttribute('lang'),
    })),
  );
  expect(lines).toHaveLength(mixedLines.length);
  for (const line of lines) {
    expect(line.dir).toBe(/[\u0600-\u06ff]/.test(line.text) ? 'rtl' : 'ltr');
    // Arabic lines are tagged as Arabic, and only those.
    expect(line.lang).toBe(line.dir === 'rtl' ? 'ar' : null);
  }
  // Neither the text box nor the saved file has direction marks.
  expect(text).not.toMatch(bidiMarks);
  const saved = await download(page, () => page.locator('#ocr-download').click());
  expect(new TextDecoder().decode(saved.bytes)).not.toMatch(bidiMarks);
  expect(problems).toEqual([]);
});

test('does not skip a scanned page for a small text footer', async ({ page }) => {
  const { problems } = await open(page);
  await chooseLangs(page, ['English', 'Arabic']);
  await page.locator('input[type=file]').setInputFiles(fixture(watermarkPdf));
  await page.getByRole('checkbox', { name: 'Skip pages that already have text' }).check();
  await recognize(page);
  // Both pages are recognized. The footer is part of the page image, so it is read too (on
  // page 2, turned with the page, as nonsense); those lines are left out of the comparison.
  const [first = '', second = ''] = await pageTexts(page);
  const eng = first
    .split('\n')
    .filter((l) => !l.includes('PhoneScan'))
    .join('\n');
  const ara = second
    .split('\n')
    .filter((l) => /[\u0600-\u06ff]/.test(l))
    .join('\n');
  expect(errorRate(eng, paragraphs.eng)).toBeLessThanOrEqual(maxErrorRate.eng);
  expect(errorRate(ara, paragraphs.ara)).toBeLessThanOrEqual(maxErrorRate.ara);
  await expect(page.locator('.ocr-notes')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('the language data is served as GitHub Pages serves it', async ({ request }) => {
  // As is, as application/gzip: tesseract.js unpacks it itself.
  const response = await request.get('ocr/lang/eng.traineddata.gz');
  expect(response.headers()['content-type']).toBe('application/gzip');
  expect(response.headers()['content-encoding']).toBeUndefined();
  const body = await response.body();
  expect([body[0], body[1]]).toEqual([0x1f, 0x8b]);
});

test('the build names no CDN', async () => {
  // tesseract.js falls back to jsDelivr for paths that are not set; the build blocks those
  // addresses (vite.config.ts), so a path left unset fails instead of reaching another host.
  const files = (await readdir('dist', { recursive: true })).filter((f) =>
    /\.(m?js|html|css|json)$/.test(f),
  );
  expect(files.length).toBeGreaterThan(10);
  for (const file of files) {
    const text = await readFile(join('dist', file), 'utf8');
    expect(text, file).not.toMatch(/cdn\.jsdelivr\.net|unpkg\.com/);
  }
});

/** A white grayscale PNG of `width` by `height` pixels (small on disk, large decoded). */
function whitePng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const byte of b) c = (crcTable[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const row = Buffer.alloc(width + 1, 255);
  row[0] = 0; // no filter
  const raw = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y++) row.copy(raw, y * row.length);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('refuses an image above 100 million pixels before decoding it', async ({ page }) => {
  const { problems } = await open(page);
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: whitePng(10_500, 10_000) });
  await recognize(page);
  await expect(page.locator('.ocr-notes')).toHaveText(
    'huge.png: This image is 10500 × 10000 pixels, more than the 100 million this page opens. Scale it down first.',
  );
  expect(problems).toEqual([]);
});
