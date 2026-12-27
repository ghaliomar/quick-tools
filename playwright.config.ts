import { defineConfig, devices } from '@playwright/test';

// Page tests run against the built site in dist/, served by `vite preview`
// under the same base path as GitHub Pages. Build first (`npm run test:e2e`
// does).
export default defineConfig({
  testDir: 'tests',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://localhost:4173/quick-tools/',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173/quick-tools/',
    reuseExistingServer: !process.env.CI,
  },
});
