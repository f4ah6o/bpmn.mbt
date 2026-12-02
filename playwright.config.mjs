import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './compat',
  updateSnapshots: process.env.CI ? 'none' : 'missing',
  testMatch: '**/*.spec.mjs',
  use: { baseURL: 'http://127.0.0.1:4173', browserName: 'chromium', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
});
