import { globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { runnerImport } from 'vite';
import type { Tool } from '../src/tools/types';
import { colorTokens } from '../src/ui/tokens';

// The registry uses import.meta.glob, so it is loaded through Vite.
const { module: registry } = await runnerImport<{ tools: readonly Tool[] }>(
  '/src/tools/registry.ts',
  { root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'silent' },
);
const { tools } = registry;

/** Every page the build makes, as a path relative to the site root (`qr/`, `table.html`). */
const pages = globSync('**/*.html', { cwd: fileURLToPath(new URL('../pages', import.meta.url)) })
  .map((file) => file.replace(/(^|\/)index\.html$/, '$1'))
  .sort();

/** The site's root URL, from `use.baseURL` in playwright.config.ts. */
function siteURL(): URL {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error('baseURL is not set in playwright.config.ts');
  return new URL(baseURL);
}

/**
 * Records console errors, uncaught exceptions, failed requests and HTTP errors on
 * a page. Requests to other hosts are blocked and their hosts collected, so the
 * test does not depend on outside services; errors about those requests are
 * expected and not recorded.
 */
async function watch(page: Page) {
  const { origin } = siteURL();
  const isExternal = (url: string) => /^https?:/.test(url) && new URL(url).origin !== origin;
  const problems: string[] = [];
  const hosts = new Set<string>();

  await page.route(
    (url) => isExternal(url.href),
    (route) => {
      hosts.add(new URL(route.request().url()).hostname);
      return route.abort('blockedbyclient');
    },
  );
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isExternal(msg.location().url)) {
      problems.push(`console error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('requestfailed', (request) => {
    if (!isExternal(request.url())) {
      problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`);
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  return { problems, hosts };
}

/** Opens a page and waits for it to settle, including work that starts after a short delay. */
async function open(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `status of ${path}`).toBe(200);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
}

test('the registry lists tools', () => {
  expect(tools.length).toBeGreaterThan(0);
});

test('index page', async ({ page, request }) => {
  const { problems } = await watch(page);
  await open(page, '');

  const base = siteURL();
  const links = await page
    .locator('a[href]')
    .evaluateAll((anchors) => anchors.map((a) => (a as HTMLAnchorElement).href));
  const local = links
    .map((href) => new URL(href))
    .filter((url) => url.origin === base.origin)
    .map((url) => url.pathname.slice(base.pathname.length));

  for (const tool of tools) expect(local, `index links to ${tool.path}`).toContain(tool.path);
  for (const path of local) {
    expect((await request.get(path)).status(), `status of linked ${path}`).toBe(200);
  }
  expect(problems).toEqual([]);
});

for (const tool of tools) {
  test(`${tool.name} (${tool.path})`, async ({ page }) => {
    const { problems, hosts } = await watch(page);
    await open(page, tool.path);
    await expect(page).toHaveTitle(tool.name);
    expect(problems).toEqual([]);
    for (const host of hosts) {
      expect(tool.network, `${host} is listed in ${tool.id}/meta.ts`).toContain(host);
    }
  });
}

// The LaTeX Scratchpad renders the equation in a link as soon as MathJax has
// loaded. MathJax and its font are part of the build, so nothing goes to
// another host.
test('LaTeX Scratchpad renders without contacting other hosts', async ({ page }) => {
  const latex = tools.find((tool) => tool.id === 'latex');
  expect(latex?.network).toEqual([]);
  const { problems, hosts } = await watch(page);
  await open(page, `${latex?.path}#tex=x`);
  await expect(page.locator('.latex-math svg path').first()).toBeAttached();
  expect(problems).toEqual([]);
  expect([...hosts]).toEqual([]);
});

// The build adds each page's icon from the registry (src/tools/favicon.ts).
test('every page has one icon, drawn in the accent color', async ({ page }) => {
  expect(pages.length).toBeGreaterThan(tools.length);
  for (const path of pages) {
    const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
    expect(response?.status(), `status of ${path}`).toBe(200);
    const hrefs = await page
      .locator('link[rel~="icon"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    expect(hrefs, `icon links of ${path || 'index'}`).toHaveLength(1);
    const svg = decodeURIComponent(hrefs[0]?.replace(/^data:image\/svg\+xml,/, '') ?? '');
    expect(svg, `icon of ${path || 'index'}`).toContain(`fill='${colorTokens.accent.light}'`);
  }
});
