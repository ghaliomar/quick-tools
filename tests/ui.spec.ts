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

    test('focus rings use the accent color', async ({ page }) => {
      await openDemo(page);
      const seen: string[] = [];
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => {
          const element = document.activeElement;
          if (!element || element === document.body) return null;
          const style = getComputedStyle(element);
          const type = element.getAttribute('role') ?? element.getAttribute('type') ?? '';
          return {
            what: `${element.tagName.toLowerCase()} ${type}`.trim(),
            outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
          };
        });
        if (!focused) continue;
        seen.push(focused.what);
        expect(focused.outline, focused.what).toBe(
          `2px solid ${rgb(colorTokens.accent[colorScheme])}`,
        );
      }
      // Links, tabs, text and number inputs, selects, color swatches, checkboxes and buttons.
      for (const kind of [
        'a',
        'button tab',
        'input url',
        'input spinbutton',
        'input text',
        'select',
        'input color',
        'input checkbox',
        'button button',
      ]) {
        expect(seen, kind).toContain(kind);
      }
    });

    test('invalid controls show the accent focus ring', async ({ page }) => {
      await openDemo(page);
      // A key press first, so programmatic focus counts as keyboard focus.
      await page.keyboard.press('Tab');
      for (const control of [
        page.getByRole('textbox', { name: 'With error' }),
        page.getByRole('checkbox', { name: 'With error' }),
      ]) {
        await expect(control).toHaveAttribute('aria-invalid', 'true');
        await control.focus();
        const outline = await control.evaluate((element) => {
          const style = getComputedStyle(element);
          return `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`;
        });
        expect(outline).toBe(`2px solid ${rgb(colorTokens.accent[colorScheme])}`);
      }
    });

    test('form controls have a 3:1 border', async ({ page }) => {
      await openDemo(page);
      const borders = await page
        .locator('.ui-input:not([aria-invalid]), .ui-select select, .ui-textarea, .ui-color-swatch')
        .evaluateAll((elements) =>
          elements.map((element) => getComputedStyle(element).borderTopColor),
        );
      expect(borders.length).toBeGreaterThan(10);
      for (const color of borders)
        expect(color).toBe(rgb(colorTokens['control-border'][colorScheme]));
      const invalid = await page
        .getByLabel('With error', { exact: true })
        .first()
        .evaluate((element) => getComputedStyle(element).borderTopColor);
      expect(invalid).toBe(rgb(colorTokens.danger[colorScheme]));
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

test('an empty error line takes no space', async ({ page }) => {
  await openDemo(page);
  const gap = await page.getByLabel('Empty', { exact: true }).evaluate((input) => {
    const field = input.closest('.ui-field');
    if (!field) throw new Error('no field');
    return field.getBoundingClientRect().bottom - input.getBoundingClientRect().bottom;
  });
  expect(gap).toBeLessThan(0.5);
});

test('a warning shows an icon and leaves the control valid', async ({ page }) => {
  const problems = await openDemo(page);
  const input = page.getByLabel('With warning', { exact: true });
  const warning = page.locator('#' + (await input.getAttribute('id')) + '-warning');
  await expect(warning).toHaveText('Longer than 20 characters.');
  await expect(warning.locator('svg')).toBeVisible();
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
  expect(await input.getAttribute('aria-describedby')).toContain(await warning.getAttribute('id'));
  await input.fill('Short');
  await expect(warning).toHaveText('');
  await expect(page.getByLabel('Color with warning', { exact: true })).not.toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(page.getByText('Low contrast on white.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('mono fields use the mono font', async ({ page }) => {
  await openDemo(page);
  const fonts = await page.getByLabel('Monospace').evaluate((input) => ({
    field: getComputedStyle(input).fontFamily,
    mono: getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim(),
  }));
  expect(fonts.field).toBe(fonts.mono);
});

test('number field keeps every step when keys arrive faster than renders', async ({ page }) => {
  await openDemo(page);
  const size = page.getByLabel('Size');
  await size.evaluate((input) => {
    for (let i = 0; i < 30; i++) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    }
  });
  await expect(size).toHaveValue('1054');
  await expect(page.locator('.ui-preview-caption').first()).toHaveText('21 × 21 modules · 1054 px');
});

test('long toast messages wrap inside a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openDemo(page);
  await page.getByRole('button', { name: 'Show long toast' }).click();
  const toast = page.locator('.ui-toast');
  await expect(toast).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const box = await toast.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  expect(box?.height).toBeGreaterThan(40);
  // Narrow screens show the toast at the top.
  expect(box?.y).toBeLessThan(100);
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
  await expect(list).toContainText('photo.png not accepted');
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

test('ToolColumns with outputFirst puts the output first at every width', async ({ page }) => {
  await openDemo(page);
  const columns = page.locator('#demo-output-first + .ui-columns');
  await expect(columns).toHaveClass(/ui-columns-output-first/);
  for (const width of [1200, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const output = await columns.locator('.ui-columns-output').boundingBox();
    const settings = await columns.locator('.ui-columns-settings').boundingBox();
    if (!output || !settings) throw new Error('no columns');
    if (width > 600) expect(output.x).toBeLessThan(settings.x);
    else expect(output.y).toBeLessThan(settings.y);
  }
  // The page order matches what is on screen.
  const classes = await columns.evaluate((el) => [...el.children].map((c) => c.className));
  expect(classes).toEqual(['ui-columns-output', 'ui-columns-settings']);
});
