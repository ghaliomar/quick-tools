import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { deflateSync } from 'node:zlib';
import { blockColors, fixture as readFixture, includes } from './fixtures/image/files.ts';
import { readZip } from './golden/pdf.ts';

// Image Toolkit (image/): conversions from every input format, resizing, color conversion,
// metadata removal, the ZIP download, a large image, layout and accessibility.

const fixture = (name: string, mimeType = '') => ({
  name,
  mimeType,
  buffer: Buffer.from(readFixture(name)),
});

/** Opens the page; collects console errors, uncaught exceptions and requests to other hosts. */
async function open(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  await page.context().route(
    (url) => url.hostname !== '127.0.0.1',
    (route) => {
      problems.push(`request to another host: ${route.request().url()}`);
      return route.abort();
    },
  );
  await page.goto('image/');
  await expect(page.getByRole('heading', { level: 1, name: 'Image Toolkit' })).toBeVisible();
  return problems;
}

const files = (page: Page) => page.getByRole('list', { name: 'Files' }).locator('> li');
const row = (page: Page, name: string) => files(page).filter({ hasText: name });

async function add(page: Page, ...list: ReturnType<typeof fixture>[]) {
  await page.locator('input[type=file]').setInputFiles(list);
  await expect(files(page)).toHaveCount(list.length);
  await expect(files(page).filter({ hasText: 'Reading…' })).toHaveCount(0);
}

async function processAll(page: Page, count: number) {
  await page.getByRole('button', { name: 'Process' }).click();
  await expect(files(page).filter({ hasText: /Done|Failed|Skipped/ })).toHaveCount(count, {
    timeout: 60_000,
  });
}

async function download(page: Page, button: string): Promise<{ name: string; bytes: Uint8Array }> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  const path = await file.path();
  const { readFileSync } = await import('node:fs');
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(path)) };
}

interface Decoded {
  width: number;
  height: number;
  /** RGBA at the given points. */
  pixels: number[][];
}

/** Decodes an image in the page (Chromium) and reads pixels at the given points. */
async function decode(page: Page, bytes: Uint8Array, points: [number, number][]): Promise<Decoded> {
  return page.evaluate(
    async ({ data, points }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const pixels = points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
      return { width: bitmap.width, height: bitmap.height, pixels };
    },
    { data: [...bytes], points },
  );
}

/** Centers of the six color blocks in a 96 by 64 image. */
const blockCenters: [number, number][] = [
  [16, 16],
  [48, 16],
  [80, 16],
  [16, 48],
  [48, 48],
  [80, 48],
];

function expectBlocks(decoded: Decoded, tolerance: number) {
  decoded.pixels.forEach((px, i) => {
    const want = blockColors[i] ?? [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      expect(
        Math.abs((px[c] ?? 0) - (want[c] ?? 0)),
        `block ${i} channel ${c}: ${px.join(',')}`,
      ).toBeLessThanOrEqual(tolerance);
    }
  });
}

const magic: Record<string, (b: Uint8Array) => boolean> = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8,
  png: (b) => b[0] === 0x89 && b[1] === 0x50,
  webp: (b) => String.fromCharCode(...b.subarray(8, 12)) === 'WEBP',
  avif: (b) => String.fromCharCode(...b.subarray(4, 12)) === 'ftypavif',
};

function expectNoMetadata(bytes: Uint8Array) {
  for (const mark of [
    'Exif',
    'EXIF',
    'TestCam',
    'XMP',
    'xmpmeta',
    'MARK',
    'ICC_PROFILE',
    'iCCP',
    'ICCP',
  ]) {
    expect(includes(bytes, mark), mark).toBe(false);
  }
}

test.use({ viewport: { width: 1280, height: 900 } });

test('converts a JPEG with GPS, a PNG with text and a HEIC to WebP and saves a ZIP', async ({
  page,
}) => {
  const problems = await open(page);
  await page.getByLabel('Format').selectOption('webp');
  await add(
    page,
    fixture('gps.jpg', 'image/jpeg'),
    fixture('text.png', 'image/png'),
    fixture('blocks.heic'),
  );

  // What each file carries is listed before processing.
  await expect(row(page, 'gps.jpg')).toContainText('JPEG, 48 × 64');
  await expect(row(page, 'gps.jpg')).toContainText(
    'TestCam One · 2024-05-06 12:30 · Carries EXIF, XMP, IPTC, comments',
  );
  await expect(row(page, 'gps.jpg').locator('.ui-warning')).toHaveText('Has a GPS location.');
  await expect(row(page, 'text.png').locator('.ui-warning')).toHaveText('Has a GPS location.');
  await expect(row(page, 'blocks.heic')).toContainText('HEIC, 96 × 64');
  await expect(row(page, 'blocks.heic').locator('.ui-warning')).toHaveCount(0);

  await processAll(page, 3);
  await expect(files(page).filter({ hasText: 'Done' })).toHaveCount(3);
  await expect(row(page, 'gps.jpg').locator('.ui-warning')).toHaveText(
    'Has a GPS location; removed from the new file.',
  );
  await expect(page.locator('.image-status')).toContainText('3 files done');

  const zipped = await download(page, 'Download all');
  expect(zipped.name).toBe('images.zip');
  const entries = readZip(zipped.bytes);
  expect(entries.map((e) => e.name)).toEqual(['gps.webp', 'text.webp', 'blocks.webp']);
  for (const entry of entries) {
    expect(magic.webp?.(entry.bytes), entry.name).toBe(true);
    expectNoMetadata(entry.bytes);
  }
  // The JPEG was turned upright: 64 by 48 stored with orientation 6 becomes 48 by 64, and the
  // red square at the top left of the stored pixels is now at the top right.
  const [gps, text, heic] = entries;
  const upright = await decode(page, gps?.bytes ?? new Uint8Array(), [
    [40, 6],
    [6, 6],
  ]);
  expect([upright.width, upright.height]).toEqual([48, 64]);
  expect(upright.pixels[0]?.[0]).toBeGreaterThan(180);
  expect(upright.pixels[0]?.[1]).toBeLessThan(70);
  expect(upright.pixels[1]?.[0]).toBeLessThan(150);
  expectBlocks(await decode(page, text?.bytes ?? new Uint8Array(), blockCenters), 6);
  // libheif decoded the HEIC (Chromium cannot).
  expectBlocks(await decode(page, heic?.bytes ?? new Uint8Array(), blockCenters), 8);

  expect(problems).toEqual([]);
});

/** Processes one file with a format and returns the downloaded result. */
async function convert(page: Page, file: ReturnType<typeof fixture>, format: string) {
  await page.getByLabel('Format').selectOption(format);
  await add(page, file);
  await processAll(page, 1);
  await expect(files(page).first()).toContainText('Done');
  const out = await download(page, 'Download');
  await page.getByRole('button', { name: 'Clear' }).click();
  return out;
}

test('decodes every input format and writes every output format, converting colors to sRGB', async ({
  page,
}) => {
  test.slow();
  const problems = await open(page);
  const cases: [string, string, string, number][] = [
    // fixture, format, expected output, color tolerance
    ['blocks.png', 'jpeg', 'jpeg', 6],
    ['p3.jpg', 'png', 'png', 6],
    ['p3.png', 'webp', 'webp', 6],
    ['meta.webp', 'avif', 'avif', 10],
    ['p3.avif', 'png', 'png', 6],
    ['p3.heic', 'same', 'jpeg', 8],
  ];
  for (const [name, format, expected, tolerance] of cases) {
    const out = await convert(page, fixture(name), format);
    expect(out.name, name).toMatch(new RegExp(`\\.${expected === 'jpeg' ? 'jpg' : expected}$`));
    expect(magic[expected]?.(out.bytes), `${name} to ${expected}`).toBe(true);
    expectNoMetadata(out.bytes);
    if (expected === 'avif') {
      // nclx: sRGB primaries (1) and transfer (13).
      expect(includes(out.bytes, 'colrnclx\0\u0001\0\u000d'), 'AVIF tagged as sRGB').toBe(true);
    }
    const decoded = await decode(page, out.bytes, blockCenters);
    // meta.webp has orientation 3, so its blocks come out rotated by 180 degrees.
    if (name === 'meta.webp') decoded.pixels.reverse();
    expect([decoded.width, decoded.height], name).toEqual([96, 64]);
    // The Display P3 files were converted to sRGB: their pixels match the original sRGB colors.
    // meta.webp carries a P3 profile but sRGB pixels, so it is the one file whose colors move.
    if (name === 'meta.webp') {
      expect(decoded.pixels[2]?.[0], 'blue block got more saturated').toBeLessThan(42);
    } else {
      expectBlocks(decoded, tolerance);
    }
  }
  expect(problems).toEqual([]);
});

test('notes the color conversion and lists the profile', async ({ page }) => {
  const problems = await open(page);
  await add(page, fixture('p3.jpg'));
  await expect(row(page, 'p3.jpg')).toContainText('Display P3');
  await processAll(page, 1);
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText(
    'Colors converted from Display P3 to sRGB.',
  );
  expect(problems).toEqual([]);
});

test('resizes: fit, percentage, exact size, and never enlarges unless allowed', async ({
  page,
}) => {
  const problems = await open(page);
  await page.getByLabel('Format').selectOption('png');
  const run = async () => {
    await add(page, fixture('gps.jpg'));
    await processAll(page, 1);
    const out = await download(page, 'Download');
    await page.getByRole('button', { name: 'Clear' }).click();
    const d = await decode(page, out.bytes, []);
    return [d.width, d.height];
  };
  await page.getByLabel('Resize').selectOption('fit');
  await page.getByLabel('Width').fill('24');
  expect(await run()).toEqual([24, 32]);
  await page.getByLabel('Width').fill('');
  await page.getByLabel('Height').fill('16');
  expect(await run()).toEqual([12, 16]);

  await page.getByLabel('Resize').selectOption('percent');
  await page.getByLabel('Percentage').fill('50');
  expect(await run()).toEqual([24, 32]);

  await page.getByLabel('Resize').selectOption('exact');
  await page.getByLabel('Width').fill('30');
  await page.getByLabel('Height').fill('20');
  expect(await run()).toEqual([30, 20]);

  await page.getByLabel('Resize').selectOption('fit');
  await page.getByLabel('Width').fill('200');
  await page.getByLabel('Height').fill('');
  await add(page, fixture('gps.jpg'));
  await processAll(page, 1);
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText('Not enlarged');
  await expect(row(page, 'gps.jpg')).toContainText('48 × 64');
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByLabel('Allow enlarging').check();
  expect(await run()).toEqual([200, 267]);
  expect(problems).toEqual([]);
});

test('removes metadata only, keeping the image data, and skips AVIF and HEIC', async ({ page }) => {
  const problems = await open(page);
  await page.getByLabel('Remove metadata only').check();
  await expect(page.getByLabel('Format')).toHaveCount(0);
  await add(
    page,
    fixture('gps.jpg'),
    fixture('text.png'),
    fixture('meta.webp'),
    fixture('p3.heic'),
    fixture('thumb.jpg'),
  );
  await processAll(page, 5);
  await expect(row(page, 'p3.heic')).toContainText('Skipped');
  await expect(row(page, 'gps.jpg')).toContainText('Done');
  await page.getByRole('button', { name: 'gps.jpg', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText(
    'Removed: EXIF, XMP, IPTC, comments.',
  );
  const entries = readZip((await download(page, 'Download all')).bytes);
  expect(entries.map((e) => e.name)).toEqual(['gps.jpg', 'text.png', 'meta.webp', 'thumb.jpg']);
  for (const entry of entries) {
    for (const mark of ['TestCam', 'MARK', 'xmpmeta', 'Photoshop']) {
      expect(includes(entry.bytes, mark), `${entry.name}: ${mark}`).toBe(false);
    }
  }
  const [jpeg, png, webp] = entries;
  // The image data is untouched: the original's scan is in the new file, byte for byte.
  const original = readFixture('gps.jpg');
  const scan = original.subarray(original.indexOf(0xda, 100) - 1, original.lastIndexOf(0xd9) + 1);
  expect(Buffer.from(jpeg?.bytes ?? []).includes(Buffer.from(scan))).toBe(true);
  // The orientation stays, so browsers still show it upright.
  const shown = await decode(page, jpeg?.bytes ?? new Uint8Array(), []);
  expect([shown.width, shown.height]).toEqual([48, 64]);
  expect((png?.bytes.length ?? 0) < readFixture('text.png').length).toBe(true);
  expect(includes(webp?.bytes ?? new Uint8Array(), 'ICCP')).toBe(true);
  expect(problems).toEqual([]);
});

/** A PNG of a gradient, quick to write and small, but large in pixels. */
function largePng(width: number, height: number): Buffer {
  const rowBytes = 1 + width * 3;
  const raw = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const at = y * rowBytes;
    for (let x = 0; x < width; x++) {
      raw[at + 1 + x * 3] = x & 0xff;
      raw[at + 2 + x * 3] = y & 0xff;
      raw[at + 3 + x * 3] = 128;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    let crc = 0xffffffff;
    for (const b of body) {
      crc ^= b;
      for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('a 42-megapixel image is processed alone while the page stays responsive', async ({
  page,
}) => {
  test.slow();
  const problems = await open(page);
  await page.getByLabel('Format').selectOption('jpeg');
  await page.getByLabel('Resize').selectOption('fit');
  await page.getByLabel('Width').fill('2000');
  const big = { name: 'large.png', mimeType: 'image/png', buffer: largePng(7500, 5600) };
  await page.locator('input[type=file]').setInputFiles([big, fixture('blocks.png')]);
  await expect(files(page).filter({ hasText: 'Ready' })).toHaveCount(2);
  await expect(row(page, 'large.png')).toContainText('7500 × 5600');

  // Watch the page's main thread: the longest gap between timer callbacks.
  await page.evaluate(() => {
    const w = window as unknown as { gap: number; last: number };
    w.gap = 0;
    w.last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.gap = Math.max(w.gap, now - w.last);
      w.last = now;
    }, 20);
  });
  await page.getByRole('button', { name: 'Process' }).click();
  await expect(row(page, 'large.png')).toContainText('Working…');
  // Above 40 million pixels the image runs alone, so the small file waits.
  await expect(row(page, 'blocks.png')).toContainText('Waiting');
  // The page still takes input while the worker runs.
  await page.getByRole('button', { name: 'blocks.png', exact: true }).click();
  await expect(page.getByRole('button', { name: 'blocks.png', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(files(page).filter({ hasText: 'Done' })).toHaveCount(2, { timeout: 120_000 });
  const gap = await page.evaluate(() => (window as unknown as { gap: number }).gap);
  expect(gap).toBeLessThan(500);
  await expect(row(page, 'large.png')).toContainText('2000 × 1493');
  expect(problems).toEqual([]);
});

test('cancel stops the work', async ({ page }) => {
  const problems = await open(page);
  await page.getByLabel('Format').selectOption('avif');
  await page.getByLabel('AVIF speed').fill('0');
  const big = { name: 'large.png', mimeType: 'image/png', buffer: largePng(3000, 2000) };
  await page.locator('input[type=file]').setInputFiles([big]);
  await expect(files(page).filter({ hasText: 'Ready' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Process' }).click();
  await expect(row(page, 'large.png')).toContainText('Working…');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, 'large.png')).toContainText('Cancelled');
  await expect(page.getByRole('button', { name: 'Process' })).toBeEnabled();
  expect(problems).toEqual([]);
});

test('refuses files over the limits and other file types', async ({ page }) => {
  const problems = await open(page);
  await page
    .locator('input[type=file]')
    .setInputFiles([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }]);
  await expect(page.locator('.image-notice')).toContainText('notes.txt');
  await page
    .locator('input[type=file]')
    .setInputFiles([
      { name: 'fake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not really a jpeg') },
    ]);
  await expect(row(page, 'fake.jpg')).toContainText('Not a JPEG, PNG, WebP, AVIF or HEIC file.');
  expect(problems).toEqual([]);
});

/** Pixels at the centers of the four quarters of an image of this size. */
function quarterCenters(width: number, height: number): [number, number][] {
  const x = [Math.floor(width / 4), Math.floor((width * 3) / 4)];
  const y = [Math.floor(height / 4), Math.floor((height * 3) / 4)];
  return [
    [x[0] ?? 0, y[0] ?? 0],
    [x[1] ?? 0, y[0] ?? 0],
    [x[0] ?? 0, y[1] ?? 0],
    [x[1] ?? 0, y[1] ?? 0],
  ];
}

test('turns AVIF and HEIC files upright like the JPEG with the same EXIF orientation', async ({
  page,
}) => {
  const problems = await open(page);
  for (const name of ['orient-2.avif', 'orient-5.avif', 'orient-7.avif', 'orient-5.heic']) {
    const o = Number(/orient-(\d)/.exec(name)?.[1]);
    const out = await convert(page, fixture(name), 'png');
    // Chromium applies the EXIF orientation of a JPEG when it decodes it.
    const reference = await decode(page, readFixture(`orient-${o}.jpg`), []);
    const points = quarterCenters(reference.width, reference.height);
    const want = await decode(page, readFixture(`orient-${o}.jpg`), points);
    const got = await decode(page, out.bytes, points);
    expect([got.width, got.height], name).toEqual([want.width, want.height]);
    got.pixels.forEach((px, i) => {
      for (let c = 0; c < 3; c++) {
        expect(
          Math.abs((px[c] ?? 0) - (want.pixels[i]?.[c] ?? 0)),
          `${name} quarter ${i}`,
        ).toBeLessThanOrEqual(16);
      }
    });
  }
  // The file list shows the HEIC at the size it is shown, not as stored.
  await add(page, fixture('orient-5.heic'));
  await expect(row(page, 'orient-5.heic')).toContainText('HEIC, 40 × 60');
  await expect(row(page, 'orient-5.heic')).toContainText('TestCam One');
  await expect(row(page, 'orient-5.heic').locator('.ui-warning')).toHaveText('Has a GPS location.');
  expect(problems).toEqual([]);
});

test('warns about a JPEG that is cut off', async ({ page }) => {
  const problems = await open(page);
  await add(page, fixture('cut.jpg'));
  await expect(row(page, 'cut.jpg').locator('.ui-warning')).toHaveText(
    'The file is cut off; the end of the image is missing.',
  );
  await processAll(page, 1);
  await expect(row(page, 'cut.jpg')).toContainText('Done, with a warning');
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText('The file is cut off');
  expect(problems).toEqual([]);
});

test('saves the settings', async ({ page }) => {
  await open(page);
  await page.getByLabel('Format').selectOption('avif');
  await page.getByLabel('AVIF quality').fill('40');
  await page.getByLabel('Resize').selectOption('percent');
  await page.reload();
  await expect(page.getByLabel('Format')).toHaveValue('avif');
  await expect(page.getByLabel('AVIF quality')).toHaveValue('40');
  await expect(page.getByLabel('Resize')).toHaveValue('percent');
  const saved = await page.evaluate(() => localStorage.getItem('quick-tools:image'));
  expect(JSON.parse(saved ?? '{}')).toMatchObject({
    format: 'avif',
    avifQuality: 40,
    resize: 'percent',
  });
});

async function withBatch(page: Page) {
  await add(page, fixture('gps.jpg'), fixture('p3.heic'), fixture('text.png'));
  await processAll(page, 3);
  await page.getByRole('button', { name: 'gps.jpg', exact: true }).click();
  await page.getByRole('tab', { name: 'Split' }).click();
}

test('passes axe in light and dark mode', async ({ page }) => {
  const problems = await open(page);
  await page.getByLabel('Format').selectOption('webp');
  await withBatch(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    expect(results.violations.map((v) => `${scheme} ${v.id}: ${v.help}`)).toEqual([]);
  }
  // At actual size the preview scrolls: it is a named region in the Tab order.
  await page.getByLabel('Actual size').check();
  const stage = page.getByRole('region', { name: 'gps.jpg at actual size' });
  await expect(stage).toHaveAttribute('tabindex', '0');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    expect(results.violations.map((v) => `actual size, ${scheme} ${v.id}: ${v.help}`)).toEqual([]);
  }
  expect(problems).toEqual([]);
});

test('fits a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = await open(page);
  await withBatch(page);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  for (const button of await page.getByRole('button').all()) {
    if (!(await button.isVisible())) continue;
    const box = await button.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(390);
  }
  expect(problems).toEqual([]);
});
