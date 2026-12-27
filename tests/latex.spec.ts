import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readPngInfo } from '../src/shared/export/png';
import { pngSize } from '../src/tools/latex/export';
import { colorTokens } from '../src/ui/tokens';

// LaTeX Scratchpad (latex.html), rendered with MathJax in the page.

const MATRIX = '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}';

/**
 * Collects console errors, uncaught exceptions, failed requests and every
 * request that leaves the site. Requests to other hosts are blocked.
 */
async function watch(page: Page) {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error('baseURL is not set in playwright.config.ts');
  const { origin } = new URL(baseURL);
  const problems: string[] = [];
  const external: string[] = [];
  await page.route(
    (url) => /^https?:/.test(url.href) && url.origin !== origin,
    (route) => {
      external.push(route.request().url());
      return route.abort('blockedbyclient');
    },
  );
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      problems.push(`console ${msg.type()}: ${msg.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('requestfailed', (request) => {
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`);
  });
  return { problems, external };
}

const math = (page: Page) => page.locator('.latex-math svg');
const box = (page: Page) => page.getByRole('textbox', { name: 'LaTeX' });

async function rendered(page: Page) {
  await expect(math(page).locator('path').first()).toBeAttached();
  await expect(page.locator('.latex-output')).not.toHaveClass(/latex-stale/);
}

test('renders a matrix from a share link with a raw &', async ({ page }) => {
  const { problems, external } = await watch(page);
  await page.goto(`latex.html#tex=${MATRIX}`);
  await expect(box(page)).toHaveValue(MATRIX);
  await rendered(page);
  // Four entries and two parentheses.
  expect(await math(page).locator('path').count()).toBeGreaterThanOrEqual(6);
  await expect(page.getByRole('img', { name: MATRIX })).toBeVisible();
  // The link has been read: the hash is gone and the equation is saved.
  expect(new URL(page.url()).hash).toBe('');
  const saved = await page.evaluate(() => localStorage.getItem('quick-tools:latex'));
  expect(JSON.parse(saved ?? 'null')).toEqual({ tex: MATRIX, size: '\\Large', inline: false });
  expect(problems).toEqual([]);
  expect(external).toEqual([]);
});

test('a share link overrides the saved equation and keeps the saved options', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'quick-tools:latex',
        JSON.stringify({ tex: 'saved', size: '\\huge', inline: true }),
      );
    }
  });
  await page.goto('latex.html#tex=a%2Bb');
  await expect(box(page)).toHaveValue('a+b');
  await expect(page.getByLabel('Size')).toHaveValue('\\huge');
  await expect(page.getByLabel('Inline (text style)')).toBeChecked();
  await rendered(page);
});

test('loads state saved by the page before the port, and restores it after a reload', async ({
  page,
}) => {
  const { problems } = await watch(page);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'quick-tools:latex',
        JSON.stringify({ tex: 'E = mc^2', size: '', inline: true }),
      );
    }
  });
  await page.goto('latex.html');
  await expect(box(page)).toHaveValue('E = mc^2');
  await expect(page.getByLabel('Size')).toHaveValue('');
  await expect(page.getByLabel('Inline (text style)')).toBeChecked();
  await rendered(page);

  await box(page).fill('\\sqrt{2}');
  await page.getByLabel('Size').selectOption({ label: 'huge' });
  await page.getByLabel('Inline (text style)').uncheck();
  await rendered(page);
  await page.reload();
  await expect(box(page)).toHaveValue('\\sqrt{2}');
  await expect(page.getByLabel('Size')).toHaveValue('\\huge');
  await expect(page.getByLabel('Inline (text style)')).not.toBeChecked();
  await rendered(page);
  expect(problems).toEqual([]);
});

test('shows MathJax errors under the preview without console errors', async ({ page }) => {
  const { problems } = await watch(page);
  await page.goto('latex.html#tex=x^2');
  await rendered(page);
  await box(page).fill('\\frac{1}{');
  const error = page.locator('.latex-error');
  await expect(error).toHaveText('Missing close brace');
  await expect(error).toHaveCSS('color', /rgb/);
  // The last good render stays, dimmed.
  await expect(page.locator('.latex-output')).toHaveClass(/latex-stale/);
  await expect(math(page)).toHaveCount(1);
  await box(page).fill('\\foo');
  await expect(error).toHaveText('Undefined control sequence \\foo');
  await box(page).fill('x^2');
  await expect(error).toBeEmpty();
  await rendered(page);
  expect(problems).toEqual([]);
});

test('waits for a pause in typing; Ctrl+Enter renders at once', async ({ page }) => {
  await page.clock.install();
  await page.goto('latex.html#tex=a');
  await rendered(page);
  await box(page).fill('b');
  await page.clock.runFor(600);
  await expect(page.locator('.latex-output')).toHaveClass(/latex-stale/);
  await page.clock.runFor(150);
  await expect(page.getByRole('img', { name: 'b' })).toBeVisible();
  await rendered(page);

  await box(page).fill('c');
  await box(page).press('Control+Enter');
  await expect(page.getByRole('img', { name: 'c' })).toBeVisible();
  await rendered(page);
});

test('Tab inserts two spaces, and Esc then Tab moves on', async ({ page }) => {
  await page.goto('latex.html');
  await box(page).fill('a');
  await box(page).press('End');
  await box(page).press('Tab');
  await expect(box(page)).toHaveValue('a  ');
  await expect(box(page)).toBeFocused();
  await box(page).press('Escape');
  await box(page).press('Tab');
  await expect(box(page)).not.toBeFocused();
  await expect(box(page)).toHaveValue('a  ');
});

test('downloads a vector SVG with black ink', async ({ page }) => {
  await page.goto(`latex.html#tex=${MATRIX}`);
  await rendered(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download SVG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('equation.svg');
  const file = await readFile(await download.path(), 'utf8');
  expect(file).not.toContain('currentColor');
  const check = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = doc.documentElement;
    return {
      parsed: !doc.querySelector('parsererror'),
      name: svg.localName,
      namespace: svg.namespaceURI,
      width: svg.getAttribute('width'),
      height: svg.getAttribute('height'),
      paths: svg.querySelectorAll('path').length,
      images: svg.querySelectorAll('image, foreignObject').length,
      fill: svg.querySelector('g')?.getAttribute('fill'),
    };
  }, file);
  expect(check).toMatchObject({
    parsed: true,
    name: 'svg',
    namespace: 'http://www.w3.org/2000/svg',
    images: 0,
    fill: '#000000',
  });
  expect(check.width).toMatch(/^\d+(\.\d+)?pt$/);
  expect(check.height).toMatch(/^\d+(\.\d+)?pt$/);
  expect(check.paths).toBeGreaterThanOrEqual(6);
});

test('downloads a 300 dpi PNG with black ink on a transparent background', async ({ page }) => {
  await page.goto(`latex.html#tex=${MATRIX}`);
  await rendered(page);
  const viewBox = await math(page).getAttribute('viewBox');
  const [, , width = 0, height = 0] = (viewBox ?? '').split(' ').map(Number);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('equation.png');
  const bytes = await readFile(await download.path());
  const info = readPngInfo(bytes);
  expect({ width: info.width, height: info.height }).toEqual(pngSize({ width, height }));
  // \Large matrix at 10 pt: wider than 100 px at 300 dpi.
  expect(info.width).toBeGreaterThan(100);
  expect(info.dpi).toBeCloseTo(300, 1);

  const pixels = await page.evaluate(
    async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: 'image/png' }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no context');
      context.drawImage(bitmap, 0, 0);
      const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let transparent = 0;
      let ink = 0;
      let colored = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const [r = 0, g = 0, b = 0, a = 0] = rgba.subarray(i, i + 4);
        if (a === 0) transparent++;
        else if (a > 200 && r < 30 && g < 30 && b < 30) ink++;
        else if (a > 200 && (r > 60 || g > 60 || b > 60)) colored++;
      }
      return { corner: rgba[3], transparent, ink, colored };
    },
    [...bytes],
  );
  expect(pixels.corner).toBe(0);
  expect(pixels.transparent).toBeGreaterThan(0);
  expect(pixels.ink).toBeGreaterThan(100);
  expect(pixels.colored).toBe(0);
});

test('makes no request outside the site', async ({ page }) => {
  const { problems, external } = await watch(page);
  const local: string[] = [];
  page.on('request', (request) => local.push(new URL(request.url()).pathname));
  await page.goto(`latex.html#tex=${MATRIX}`);
  await rendered(page);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  await page.getByRole('button', { name: 'Download PNG' }).click();
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
  for (const path of local) expect(path).toMatch(/^\/quick-tools\/(latex\.html|assets\/)/);
  expect(problems).toEqual([]);
});

test('a new share link on the open page replaces the equation', async ({ page }) => {
  await page.goto('latex.html#tex=a');
  await rendered(page);
  await page.evaluate(() => {
    location.hash = 'tex=b&c';
  });
  await expect(box(page)).toHaveValue('b&c');
  await expect(page).toHaveURL(/latex\.html$/);
});

test('copies the LaTeX and a share link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`latex.html#tex=${MATRIX}`);
  await rendered(page);
  await page.getByRole('button', { name: 'Copy LaTeX' }).click();
  await expect(page.getByRole('status')).toHaveText('LaTeX copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MATRIX);
  await page.getByRole('button', { name: 'Share link' }).click();
  await expect(page.getByRole('status')).toHaveText('Share link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(new URL(`latex.html#tex=${encodeURIComponent(MATRIX)}`, page.url()).href);
});

/** `rgb(r, g, b)` for a `#rrggbb` color, as getComputedStyle reports it. */
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('the preview uses the text color and passes an axe check', async ({ page }) => {
      const { problems } = await watch(page);
      await page.goto(`latex.html#tex=${MATRIX}`);
      await rendered(page);
      const fill = await math(page)
        .locator('path')
        .first()
        .evaluate((path) => getComputedStyle(path).fill);
      expect(fill).toBe(rgb(colorTokens.fg[colorScheme]));
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

      await box(page).fill('\\frac{1}{');
      await expect(page.locator('.latex-error')).toHaveText('Missing close brace');
      const withError = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(withError.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      expect(problems).toEqual([]);
    });
  });
}
