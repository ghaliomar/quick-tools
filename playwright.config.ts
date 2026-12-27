import { defineConfig, devices } from '@playwright/test';

// Page tests run against the built site in dist/, served by `vite preview`
// under the same base path as GitHub Pages. Build first (`npm run test:e2e`
// does).
//
// QT_PREVIEW_PORT sets the port (default 4173), so runs in separate clones can
// each use their own. A server already listening on the port is reused only
// when QT_REUSE_SERVER=1; otherwise the run fails rather than test whatever
// that server serves. The host is fixed to 127.0.0.1 so the server and the
// browser agree on IPv4.
const host = '127.0.0.1';
const portText = process.env.QT_PREVIEW_PORT || '4173';
if (!/^[1-9]\d*$/.test(portText) || Number(portText) > 65535) {
  throw new Error(`QT_PREVIEW_PORT must be a port number from 1 to 65535, not "${portText}"`);
}
const port = Number(portText);
const origin = `http://${host}:${port}`;

export default defineConfig({
  testDir: 'tests',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `${origin}/quick-tools/`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx vite preview --host ${host} --port ${port} --strictPort`,
    url: `${origin}/quick-tools/`,
    reuseExistingServer: process.env.QT_REUSE_SERVER === '1',
  },
});
