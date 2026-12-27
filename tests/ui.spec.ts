import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { colorTokens } from '../src/ui/tokens';

// The UI components demo page at ui/. It is not a tool, so the smoke test does
// not open it.

/** Opens the demo page and collects console errors and uncaught exceptions. */
async function openDemo(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  const response = await page.goto('ui/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'UI components' })).toBeVisible();
  return problems;
}

/** `rgb(r, g, b)` for a `#rrggbb` color, as getComputedStyle reports it. */
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('uses the token colors', async ({ page }) => {
      await openDemo(page);
      const body = await page.evaluate(() => {
        const style = getComputedStyle(document.body);
        return { background: style.backgroundColor, color: style.color };
      });
      expect(body.background).toBe(rgb(colorTokens.bg[colorScheme]));
      expect(body.color).toBe(rgb(colorTokens.fg[colorScheme]));
    });

    test('passes an axe check', async ({ page }) => {
      const problems = await openDemo(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('passes an axe check with a toast on screen', async ({ page }) => {
      await openDemo(page);
      await page.getByRole('button', { name: 'Show toast' }).click();
      await expect(page.getByRole('status')).toHaveText('Copied');
      // Contrast is checked once the fade-in has finished.
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const results = await new AxeBuilder({ page }).include('.ui-toast-region').analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  });
}

test('controls are at least 44 px tall', async ({ page }) => {
  const problems = await openDemo(page);
  const controls = page.locator(
    [
      'button',
      'select',
      'textarea',
      'input:not([type="checkbox"]):not([type="file"])',
      'label.ui-check',
    ].join(', '),
  );
  const sizes = await controls.evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      const name =
        element.getAttribute('aria-label') ?? element.id ?? element.textContent?.trim() ?? '';
      return { what: `${element.tagName.toLowerCase()} ${name}`, height: box.height };
    }),
  );
  expect(sizes.length).toBeGreaterThan(30);
  for (const { what, height } of sizes) expect(height, what).toBeGreaterThanOrEqual(44);
  expect(problems).toEqual([]);
});

test('tab row works with the keyboard', async ({ page }) => {
  await openDemo(page);
  const link = page.getByRole('tab', { name: 'Link' });
  await link.focus();
  await page.keyboard.press('ArrowRight');
  const text = page.getByRole('tab', { name: 'Text' });
  await expect(text).toBeFocused();
  await expect(text).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel').first().getByLabel('Text')).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Wi-Fi' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(link).toHaveAttribute('aria-selected', 'true');
});

test('focus rings use the accent color', async ({ page }) => {
  await openDemo(page);
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement ?? document.body);
    return { color: style.outlineColor, width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(outline).toEqual({ color: rgb(colorTokens.accent.light), width: '2px', style: 'solid' });
});

test('file drop lists accepted and rejected files', async ({ page }) => {
  await openDemo(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open files' }).click();
  await (
    await chooser
  ).setFiles([
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') },
  ]);
  const list = page.getByRole('list', { name: 'Files' });
  await expect(list).toContainText('notes.txt');
  await expect(list).toContainText('photo.png not a text file');
});

test('settings update the preview caption', async ({ page }) => {
  await openDemo(page);
  const size = page.getByLabel('Size');
  await size.fill('2048');
  await expect(page.locator('.ui-preview-caption').first()).toHaveText('21 × 21 modules · 2048 px');
  await size.fill('9000');
  await size.blur();
  await expect(size).toHaveValue('4096');
});
