import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { runnerImport } from 'vite';
import type { Tool } from '../src/tools/types';

// The registry uses import.meta.glob, so it is loaded through Vite.
const { module: registry } = await runnerImport<{ tools: readonly Tool[] }>(
  '/src/tools/registry.ts',
  { root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'silent' },
);
const { tools } = registry;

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

// An empty LaTeX Scratchpad sends nothing, so the check above never sees its
// renderer. With an equation in the link it renders on load, and the request
// goes to the host its meta.ts lists (blocked before it leaves the machine).
test('LaTeX Scratchpad contacts only its listed host', async ({ page }) => {
  const latex = tools.find((tool) => tool.id === 'latex');
  expect(latex?.network.length).toBeGreaterThan(0);
  const { problems, hosts } = await watch(page);
  await open(page, `${latex?.path}#tex=x`);
  expect(problems).toEqual([]);
  expect([...hosts].sort()).toEqual([...(latex?.network ?? [])].sort());
});
