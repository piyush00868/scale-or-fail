import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3030'
export default defineConfig({
  testDir: './e2e',
  timeout: 180000,
  expect: { timeout: 15000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL, browserName: 'chromium', viewport: { width: 1440, height: 900 }, screenshot: 'only-on-failure' },
  outputDir: '.local/checks/' + Date.now(),
  webServer: {
    command: 'node local-tool.mjs next dev --webpack -H 127.0.0.1 -p 3030',
    url: baseURL, reuseExistingServer: true, timeout: 180000,
  },
})
