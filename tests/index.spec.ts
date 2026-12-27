import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { runnerImport } from 'vite';
import type { ToolGroup } from '../src/tools/types';
import { colorTokens } from '../src/ui/tokens';

// The index page, generated from the tool registry. The smoke test checks
// that its links work; these tests check the layout and the filter.

// The registry uses import.meta.glob, so it is loaded through Vite.
const { module: registry } = await runnerImport<{ groups: readonly ToolGroup[] }>(
  '/src/tools/registry.ts',
  { root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'silent' },
);
const { groups } = registry;
const allTools = groups.flatMap((group) => group.tools);

/**
 * Opens the index, waits until the prerendered page is hydrated and collects
 * console errors, console warnings and uncaught exceptions.
 */
async function openIndex(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      problems.push(`console ${msg.type()}: ${msg.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  const response = await page.goto('');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'Quick tools' })).toBeVisible();
  await page.locator('[data-ready]').waitFor();
  return problems;
}

/** `rgb(r, g, b)` for a `#rrggbb` color, as getComputedStyle reports it. */
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

/** Names of the tools listed, by group heading. */
async function listed(page: Page) {
  return page.locator('main section').evaluateAll((sections) =>
    sections.map((section) => ({
      group: section.querySelector('h2')?.textContent ?? '',
      tools: [...section.querySelectorAll('.ix-tool-name')].map((name) => name.textContent ?? ''),
    })),
  );
}

const filter = (page: Page) => page.getByRole('searchbox', { name: 'Find a tool' });
const status = (page: Page) => page.getByRole('status');

test('lists every registered tool in its group', async ({ page }) => {
  const problems = await openIndex(page);
  await expect(page).toHaveTitle('Quick tools');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  expect(await listed(page)).toEqual(
    groups.map((group) => ({ group: group.name, tools: group.tools.map((tool) => tool.name) })),
  );
  for (const tool of allTools) {
    const link = page.getByRole('link', { name: tool.name });
    await expect(link).toHaveAttribute('href', tool.path);
    await expect(link).toContainText(tool.description);
  }
  await expect(page.getByRole('link', { name: 'ghaliomar.com' })).toHaveAttribute(
    'href',
    'https://ghaliomar.com/',
  );
  await expect(page.getByRole('link', { name: 'Source on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/ghaliomar/quick-tools',
  );
  expect(problems).toEqual([]);
});

test('/ focuses the filter, but not while typing in it', async ({ page }) => {
  await openIndex(page);
  await expect(filter(page)).not.toBeFocused();
  await page.keyboard.press('/');
  await expect(filter(page)).toBeFocused();
  await expect(filter(page)).toHaveValue('');
  await page.keyboard.type('a/b');
  await expect(filter(page)).toHaveValue('a/b');

  // From a focused link too.
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Source on GitHub' }).focus();
  await page.keyboard.press('/');
  await expect(filter(page)).toBeFocused();
});

test('filtering hides tools and empty groups, and Escape clears it', async ({ page }) => {
  await openIndex(page);
  await filter(page).fill('barcode');
  const expected = groups
    .map((group) => ({
      group: group.name,
      tools: group.tools
        .filter((tool) =>
          [tool.name, tool.description, ...tool.keywords, ...tool.formats]
            .join(' ')
            .toLowerCase()
            .includes('barcode'),
        )
        .map((tool) => tool.name),
    }))
    .filter((group) => group.tools.length > 0);
  expect(expected.length).toBeLessThan(groups.length);
  expect(await listed(page)).toEqual(expected);
  const count = expected.flatMap((group) => group.tools).length;
  await expect(status(page)).toHaveText(count === 1 ? '1 tool matches' : `${count} tools match`);

  await filter(page).press('Escape');
  await expect(filter(page)).toHaveValue('');
  await expect(filter(page)).not.toBeFocused();
  await expect(status(page)).toHaveText('');
  expect((await listed(page)).flatMap((group) => group.tools)).toHaveLength(allTools.length);
});

test('every word must match, in any case', async ({ page }) => {
  await openIndex(page);
  await filter(page).fill('QR  svg');
  expect((await listed(page)).flatMap((group) => group.tools)).toEqual(['QR Code Generator']);
  await expect(status(page)).toHaveText('1 tool matches');
});

test('a query with no match shows one line', async ({ page }) => {
  await openIndex(page);
  await filter(page).fill('zzzz-no-such-tool');
  await expect(page.locator('main section')).toHaveCount(0);
  await expect(page.getByText('No tools match.', { exact: true })).toBeVisible();
  await expect(status(page)).toHaveText('No tools match');
  await filter(page).press('Enter');
  await expect(page).toHaveURL(/\/quick-tools\/$/);
});

test('Enter opens the first match', async ({ page }) => {
  await openIndex(page);
  await page.keyboard.press('/');
  await page.keyboard.type('diff');
  const diff = allTools.find((tool) => tool.id === 'diff');
  if (!diff) throw new Error('no diff tool');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/quick-tools/${diff.path.replace('.', '\\.')}$`));
});

test('Enter with an empty filter does nothing', async ({ page }) => {
  await openIndex(page);
  await page.keyboard.press('/');
  await page.keyboard.press('Enter');
  await page.keyboard.type('qr');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/quick-tools\/$/);
  await expect(filter(page)).toBeFocused();
});

test('tools that contact other hosts say so, and the filter knows', async ({ page }) => {
  await openIndex(page);
  const online = allTools.filter((tool) => tool.network.length > 0).map((tool) => tool.name);
  const offline = allTools.filter((tool) => tool.network.length === 0).map((tool) => tool.name);
  for (const name of online) {
    await expect(page.getByRole('link', { name }).locator('.ix-tool-note')).toHaveText(
      'needs internet',
    );
  }
  for (const name of offline) {
    await expect(page.getByRole('link', { name }).locator('.ix-tool-note')).toHaveCount(0);
  }
  await filter(page).fill('offline');
  expect((await listed(page)).flatMap((group) => group.tools).sort()).toEqual(offline.sort());
  await filter(page).fill('internet');
  expect((await listed(page)).flatMap((group) => group.tools).sort()).toEqual(online.sort());
});

test('the built page already lists every tool', async ({ request }) => {
  const html = await (await request.get('')).text();
  for (const tool of allTools) {
    expect(html).toContain(`href="${tool.path}"`);
    expect(html).toContain(`>${tool.name}<`);
  }
  expect(html).toMatch(/class="ix-filter"[^>]*>/);
  expect(html).not.toMatch(/class="ix-filter"[^>]*\shidden/);
  expect(html).toMatch(
    /<noscript[\s\S]*?\.ix-filter\s*\{\s*display:\s*none;?\s*\}[\s\S]*?<\/noscript/,
  );
});

test('the page does not shift while it loads', async ({ page }) => {
  await page.addInitScript(() => {
    const record = window as unknown as { shift: number };
    record.shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        record.shift += (entry as unknown as { value: number }).value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await openIndex(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBe(0);
});

test('text typed before hydration is kept and filters the list', async ({ page }) => {
  // Hold the page's script back, type into the prerendered box, then let it run.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/assets\/index-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('', { waitUntil: 'commit' });
  await filter(page).waitFor();
  await filter(page).fill('diff');
  release();
  await page.locator('[data-ready]').waitFor();
  await expect(filter(page)).toHaveValue('diff');
  expect((await listed(page)).flatMap((group) => group.tools)).toEqual(['Diff Checker']);
});

test('hydration keeps the prerendered rows', async ({ page }) => {
  // Counts removed rows from the start of parsing; hydrating in place removes none.
  await page.addInitScript(() => {
    const record = window as unknown as { removedRows: number };
    record.removedRows = 0;
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.removedNodes) {
          if (node instanceof Element && node.querySelector('.ix-tool, .ix-tool-name')) {
            record.removedRows += 1;
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const problems = await openIndex(page);
  expect(
    await page.evaluate(() => (window as unknown as { removedRows: number }).removedRows),
  ).toBe(0);
  expect(problems).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('lists the tools and hides the filter', async ({ page }) => {
    const response = await page.goto('');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Quick tools' })).toBeVisible();
    expect(await listed(page)).toEqual(
      groups.map((group) => ({ group: group.name, tools: group.tools.map((tool) => tool.name) })),
    );
    for (const tool of allTools) {
      await expect(page.getByRole('link', { name: tool.name })).toHaveAttribute('href', tool.path);
    }
    await expect(page.getByText('Find a tool')).toBeHidden();
    await expect(page.locator('#ix-filter')).toBeHidden();
  });
});

test('works at 390 px wide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = await openIndex(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // The height that responds to a tap at the element's horizontal center,
  // which includes the breadcrumb and footer links' ::after areas.
  const targets = await page.locator('a, input').evaluateAll((elements) =>
    elements.map((element) => {
      element.scrollIntoView({ block: 'center' });
      const box = element.getBoundingClientRect();
      const x = box.left + box.width / 2;
      let height = 0;
      for (let y = Math.floor(box.top) - 40; y <= box.bottom + 40; y++) {
        if (element.contains(document.elementFromPoint(x, y))) height++;
      }
      return { what: element.textContent?.trim() || element.id, height };
    }),
  );
  for (const { what, height } of targets) expect(height, what).toBeGreaterThanOrEqual(44);
  expect(problems).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('passes an axe check', async ({ page }) => {
      const problems = await openIndex(page);
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
      const results = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

      await filter(page).fill('zzzz-no-such-tool');
      const empty = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(empty.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('shows the accent focus ring on the filter and on links', async ({ page }) => {
      await openIndex(page);
      const accent = rgb(colorTokens.accent[colorScheme]);
      const outline = (selector: string) =>
        page.locator(selector).evaluate((element) => {
          const style = getComputedStyle(element);
          return `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`;
        });

      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'ghaliomar.com' })).toBeFocused();
      expect(await outline(':focus')).toBe(`2px solid ${accent}`);
      await page.keyboard.press('Tab');
      await expect(filter(page)).toBeFocused();
      expect(await outline('.ix-search')).toBe(`2px solid ${accent}`);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: allTools[0]?.name })).toBeFocused();
      expect(await outline(':focus')).toBe(`2px solid ${accent}`);
    });

    test('the filter border reaches 3:1', async ({ page }) => {
      await openIndex(page);
      const border = await page
        .locator('.ix-search')
        .evaluate((element) => getComputedStyle(element).borderTopColor);
      expect(border).toBe(rgb(colorTokens['control-border'][colorScheme]));
    });
  });
}
