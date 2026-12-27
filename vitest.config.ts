import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    // vite.config.ts sets root to pages/; tests are found from the repository root.
    root: import.meta.dirname,
    test: {
      include: ['src/**/*.test.{ts,tsx}'],
    },
  }),
);
