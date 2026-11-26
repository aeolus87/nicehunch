import { defineConfig, devices } from '@playwright/test'

const port = process.env.BRIEFAVANE_E2E_PORT ?? '4173'
const baseURL = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,

  use: {
    baseURL,
    launchOptions: { executablePath: process.env.BRIEFAVANE_CHROMIUM },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    command: 'pnpm build && node apps/server/dist/index.js',
    env: { PORT: port, BRIEFAVANE_DB: ':memory:' },
    url: baseURL + '/api/health',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
