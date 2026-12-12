import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  retries: 0,
  forbidOnly: true,
  use: { baseURL: process.env.DEMO_URL || 'http://127.0.0.1:43827', trace: 'retain-on-failure' },
  webServer: process.env.DEMO_URL ? undefined : {
    command: 'node support/site.mjs',
    url: 'http://127.0.0.1:43827/',
    reuseExistingServer: false
  }
})
