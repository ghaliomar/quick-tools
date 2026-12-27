import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readPngInfo } from '../src/shared/export/png';
import { pngSize, pointSize } from '../src/tools/latex/export';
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

const LARGE = 1.44;

const math = (page: Page) => page.locator('.latex-math > svg');
const box = (page: Page) => page.getByRole('textbox', { name: 'LaTeX' });

/** The TeX that MathJax rendered for what the preview shows. */
const shownTex = (page: Page) =>
  page.locator('.latex-math > svg g[data-mml-node="math"]').getAttribute('data-latex');

/** Width and height of the preview SVG's viewBox. */
async function viewBox(page: Page) {
  const [, , width = 0, height = 0] = ((await math(page).getAttribute('viewBox')) ?? '')
    .split(' ')
    .map(Number);
  return { width, height };
}

/** Opens the page with an equation in the link and waits for it to render. */
async function openWith(page: Page, tex: string) {
  await page.goto('about:blank');
  await page.goto(`latex.html#tex=${encodeURIComponent(tex)}`);
  await rendered(page);
  await expect(page.getByRole('img', { name: tex.trim() })).toBeAttached();
}

/** Ink, transparency and color counts of a PNG, decoded in the page. */
function pngPixels(page: Page, bytes: Buffer) {
  return page.evaluate(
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
      let inkRight = 0;
      let inkLeft = 0;
      let colored = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const [r = 0, g = 0, b = 0, a = 0] = rgba.subarray(i, i + 4);
        const x = (i / 4) % bitmap.width;
        if (a === 0) transparent++;
        else if (a > 200 && r < 30 && g < 30 && b < 30) {
          ink++;
          if (x > bitmap.width * 0.8) inkRight++;
          if (x < bitmap.width * 0.1) inkLeft++;
        } else if (a > 200 && (r > 60 || g > 60 || b > 60)) colored++;
      }
      return { corner: rgba[3], transparent, ink, inkLeft, inkRight, colored };
    },
    [...bytes],
  );
}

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
  // From here on, time in the page only moves with runFor.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

  await box(page).fill('b');
  await page.clock.runFor(600);
  expect(await shownTex(page)).toBe('a');
  await expect(page.locator('.latex-output')).toHaveClass(/latex-stale/);
  // The preview's name follows what it shows, not the text box.
  await expect(page.getByRole('img', { name: 'a', exact: true })).toBeAttached();
  await page.clock.runFor(150);
  expect(await shownTex(page)).toBe('b');
  await expect(page.getByRole('img', { name: 'b', exact: true })).toBeAttached();

  await box(page).fill('c');
  await box(page).press('Control+Enter');
  await page.clock.runFor(50);
  expect(await shownTex(page)).toBe('c');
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
  // Sized for \Large (1.44 times 10 pt) at the default size.
  const pt = pointSize(await viewBox(page), LARGE);
  expect(check.width).toBe(`${Number(pt.width.toFixed(3))}pt`);
  expect(check.height).toBe(`${Number(pt.height.toFixed(3))}pt`);
  expect(check.paths).toBeGreaterThanOrEqual(6);
});

test('downloads a 300 dpi PNG with black ink on a transparent background', async ({ page }) => {
  await page.goto(`latex.html#tex=${MATRIX}`);
  await rendered(page);
  const box = await viewBox(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('equation.png');
  const bytes = await readFile(await download.path());
  const info = readPngInfo(bytes);
  expect({ width: info.width, height: info.height }).toEqual(pngSize(box, LARGE));
  // \Large matrix at 10 pt: wider than 100 px at 300 dpi.
  expect(info.width).toBeGreaterThan(100);
  expect(info.dpi).toBeCloseTo(300, 1);

  const pixels = await pngPixels(page, bytes);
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

test('renders top-level environments and tags at the default size', async ({ page }) => {
  const { problems } = await watch(page);
  for (const tex of [
    '\\begin{align} a &= b \\\\ c &= d \\end{align}',
    '\\begin{gather} a = b \\\\ c = d \\end{gather}',
    '\\begin{multline} a + b \\\\ + c \\end{multline}',
    '\\begin{equation} E = mc^2 \\tag{1} \\end{equation}',
    '\\begin{align*} x &= 1 \\tag{a} \\\\ y &= 2 \\end{align*}',
  ]) {
    await openWith(page, tex);
    await expect(page.getByLabel('Size')).toHaveValue('\\Large');
    await expect(page.locator('.latex-error')).toBeEmpty();
    const box = await viewBox(page);
    expect(box.width, tex).toBeGreaterThan(1000);
  }
  expect(problems).toEqual([]);
});

test('a tagged equation exports at a fixed size with its tag', async ({ page }) => {
  await openWith(page, '\\begin{equation} E = mc^2 \\tag{1} \\end{equation}');
  const box = await viewBox(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  const bytes = await readFile(await download.path());
  const info = readPngInfo(bytes);
  expect({ width: info.width, height: info.height }).toEqual(pngSize(box, LARGE));
  const pixels = await pngPixels(page, bytes);
  // "(1)" sits at the right edge, and the equation starts at the left edge.
  expect(pixels.inkRight).toBeGreaterThan(50);
  expect(pixels.inkLeft).toBeGreaterThan(20);
  expect(pixels.ink).toBeGreaterThan(pixels.inkRight * 2);
});

test('a two-row tagged align fits the preview and is cropped to the equation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openWith(page, '\\begin{align} a &= b + c \\tag{1} \\\\ d &= e \\tag{2} \\end{align}');
  const fits = await page
    .locator('.latex-output')
    .evaluate((output) => output.scrollWidth <= output.clientWidth);
  expect(fits).toBe(true);
  // Equation, gap and tag: well under twice the width of the rows alone.
  const tagged = await viewBox(page);
  await openWith(page, '\\begin{align} a &= b + c \\\\ d &= e \\end{align}');
  const rows = await viewBox(page);
  expect(tagged.width).toBeGreaterThan(rows.width);
  expect(tagged.width).toBeLessThan(rows.width + 3500);

  await openWith(page, '\\begin{align} a &= b + c \\tag{1} \\\\ d &= e \\tag{2} \\end{align}');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  const pixels = await pngPixels(page, await readFile(await download.path()));
  expect(pixels.inkLeft).toBeGreaterThan(20);
  expect(pixels.inkRight).toBeGreaterThan(20);
});

test('multline is as wide as its widest row', async ({ page }) => {
  await openWith(page, 'a + b + c');
  const first = await viewBox(page);
  await openWith(page, '+ d + e');
  const last = await viewBox(page);
  await openWith(page, '\\begin{multline} a + b + c \\\\ + d + e \\end{multline}');
  const multline = await viewBox(page);
  const widest = Math.max(first.width, last.width);
  expect(multline.width).toBeGreaterThanOrEqual(widest);
  // At most the 1 em indent on each side more.
  expect(multline.width).toBeLessThan(widest + 2500);
});

test('a tag in text style is refused', async ({ page }) => {
  const { problems } = await watch(page);
  await openWith(page, 'x');
  await page.getByLabel('Inline (text style)').check();
  for (const tex of ['x + y \\tag{1}', '\\begin{equation} x + y \\tag{2} \\end{equation}']) {
    await box(page).fill(tex);
    await box(page).press('Control+Enter');
    await expect(page.locator('.latex-error'), tex).toHaveText('Tags need display style');
  }
  await page.getByLabel('Inline (text style)').uncheck();
  await expect(page.locator('.latex-error')).toBeEmpty();
  await rendered(page);
  expect(problems).toEqual([]);
});

test('colors outside the allowed forms are refused', async ({ page }) => {
  const { problems, external } = await watch(page);
  for (const [tex, message] of [
    ['\\color{url/**/(https://example.invalid/x)}{x}', 'A color cannot be a URL'],
    ['\\color{var(--x)}{x}', 'Unsupported color'],
    ['\\colorbox{paint(x)}{x}', 'Unsupported color'],
    ['\\mmlToken{mi}[mathvariant="url(https://example.invalid/x)"]{x}', 'Unsupported mathvariant'],
  ] as const) {
    await page.goto('about:blank');
    await page.goto(`latex.html#tex=${encodeURIComponent(tex)}`);
    await expect(page.locator('.latex-error'), tex).toHaveText(message);
  }
  await page.waitForTimeout(300);
  expect(external).toEqual([]);
  expect(problems).toEqual([]);
});

test('ordinary colors render', async ({ page }) => {
  const { problems } = await watch(page);
  for (const tex of [
    '\\color{red}{x}',
    '\\color[gray]{0.5}{x}',
    '\\color[rgb]{1,0.5,0}{x}',
    '\\color[RGB]{255,128,0}{x}',
    '\\textcolor{blue}{x}',
    '\\colorbox{yellow}{x}',
    '\\fcolorbox{red}{yellow}{x}',
    '\\bbox[5px, border: 2px solid red]{x}',
    '\\begin{array}{c}\\cellcolor{yellow}x\\end{array}',
  ]) {
    await openWith(page, tex);
    await expect(page.locator('.latex-error'), tex).toBeEmpty();
  }
  expect(problems).toEqual([]);
});

test('sizes follow the LaTeX factors', async ({ page }) => {
  await openWith(page, 'x');
  for (const [label, scale] of [
    ['normal', 1],
    ['large', 1.2],
    ['Large', 1.44],
    ['LARGE', 1.728],
    ['huge', 2.074],
    ['Huge', 2.488],
  ] as const) {
    await page.getByLabel('Size').selectOption({ label });
    const { width, font } = await math(page).evaluate((svg) => ({
      width: svg.getBoundingClientRect().width,
      font: parseFloat(getComputedStyle(svg).fontSize),
    }));
    const box = await viewBox(page);
    expect(width, label).toBeCloseTo((box.width / 1000) * scale * font, 0);
    await expect(page.locator('.ui-preview-caption')).toHaveText(
      new RegExp(`^${pointSize(box, scale).width.toFixed(1)} × `),
    );
  }
  // A size command typed in the equation uses the same factors.
  const plain = await viewBox(page);
  await openWith(page, '\\Large x');
  expect((await viewBox(page)).width / plain.width).toBeCloseTo(1.44, 2);
});

test('characters missing from the TeX font use the system serif font', async ({ page }) => {
  const { problems } = await watch(page);
  const words = 'café naïve Müller señor';
  const cjk = '漢字かな混じり文';
  await openWith(page, `\\text{${words}} \\quad \\text{${cjk}}`);
  const texts = await math(page)
    .locator('text')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          font: element.getAttribute('font-family'),
        };
      }),
    );
  expect(texts.length).toBeGreaterThanOrEqual(5);
  for (const [i, text] of texts.entries()) {
    expect(text.font).toBe('serif');
    expect(text.right - text.left).toBeGreaterThan(4);
    // Each one starts after the one before it ends: nothing is drawn on top.
    if (i > 0) expect(text.left).toBeGreaterThanOrEqual((texts[i - 1]?.right ?? 0) - 1);
  }
  // At least 0.4 em for each character.
  expect((await viewBox(page)).width).toBeGreaterThan(400 * (words.length + cjk.length));
  expect(problems).toEqual([]);
});

test('mhchem arrows render without warnings', async ({ page }) => {
  const { problems } = await watch(page);
  await openWith(page, '\\ce{A -> B <=> C}');
  await expect(math(page).locator('text')).toHaveCount(0);
  expect(await math(page).locator('path').count()).toBeGreaterThanOrEqual(5);
  await openWith(page, '\\bm{x} + \\boldsymbol{y}');
  expect(problems).toEqual([]);
});

test('colors that are URLs are refused and never fetched', async ({ page }) => {
  const { problems, external } = await watch(page);
  const url = 'https://example.invalid/x';
  for (const tex of [
    `\\color{url(${url})}{x}`,
    `\\textcolor{url(${url})}{x}`,
    `\\colorbox{url(${url})}{x}`,
    `\\begin{array}{c}\\cellcolor{url(${url})}x\\end{array}`,
    `\\mmlToken{mi}[mathcolor="url(${url})"]{x}`,
    `\\mmlToken{mi}[mathbackground="url(${url})"]{x}`,
  ]) {
    await page.goto('about:blank');
    await page.goto(`latex.html#tex=${encodeURIComponent(tex)}`);
    await expect(page.locator('.latex-error'), tex).toHaveText('A color cannot be a URL');
    expect(await page.locator('.latex-output').innerHTML()).not.toContain('url(');
    await page.getByRole('button', { name: 'Download SVG' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'The equation has an error: A color cannot be a URL',
    );
  }
  await page.waitForTimeout(300);
  expect(external).toEqual([]);
  expect(problems).toEqual([]);
});

test('a bare #tex without = is not a share link', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'quick-tools:latex',
      JSON.stringify({ tex: 'saved', size: '\\Large', inline: false }),
    );
  });
  await page.goto('latex.html#tex');
  await expect(box(page)).toHaveValue('saved');
  await rendered(page);
});

test('the buttons stay put when the caption appears', async ({ page }) => {
  await page.goto('latex.html');
  const button = page.getByRole('button', { name: 'Download SVG' });
  const before = (await button.boundingBox())?.y;
  await box(page).fill('x^2');
  await box(page).press('Control+Enter');
  await rendered(page);
  await expect(page.locator('.ui-preview-caption')).toContainText('pt');
  expect((await button.boundingBox())?.y).toBe(before);
  // With an error nothing can be downloaded, so the caption is empty.
  await box(page).fill('\\frac{');
  await expect(page.locator('.latex-error')).not.toBeEmpty();
  await expect(page.locator('.ui-preview-caption')).not.toContainText('pt');
});

test('a PNG too large for a canvas is refused with a message', async ({ page }) => {
  await openWith(page, 'x \\rule{60em}{30em}');
  await page.getByLabel('Size').selectOption({ label: 'Huge' });
  const size = pngSize(await viewBox(page), 2.488);
  expect(size.width).toBeLessThanOrEqual(16384);
  expect(size.width * size.height).toBeGreaterThan(4096 * 4096);
  await page.getByRole('button', { name: 'Download PNG' }).click();
  await expect(page.getByRole('status')).toHaveText(
    `Too large for a PNG (${size.width} × ${size.height} px). Download the SVG instead.`,
  );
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
