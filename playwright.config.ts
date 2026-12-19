import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  workers: 2,
  use: { channel: process.env.PLAYWRIGHT_CHANNEL, trace: 'retain-on-failure' },
  reporter: 'list'
});
