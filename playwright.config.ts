import { defineConfig, devices } from '@playwright/test';

// Page tests run against the built site in dist/, served by `vite preview`
// under the same base path as GitHub Pages. Build first (`npm run test:e2e`
// does).
//
// QT_PREVIEW_PORT sets the port (default 4173), so runs in separate clones can
// each use their own. A server already listening on the port is reused only
// when QT_REUSE_SERVER=1; otherwise the run fails rather than test whatever
// that server serves.
const port = Number(process.env.QT_PREVIEW_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${port}/quick-tools/`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/quick-tools/`,
    reuseExistingServer: process.env.QT_REUSE_SERVER === '1',
  },
});
