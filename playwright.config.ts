import { defineConfig, devices } from '@playwright/test';

const localEdge = !!process.env.PW_LOCAL_EDGE;

/** Local runs without downloaded browsers: `PW_LOCAL_EDGE=1 npx playwright test` uses the installed Microsoft Edge. */
const projects = localEdge
  ? [
      { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
      { name: 'edge-mobile', use: { ...devices['Pixel 7'], channel: 'msedge' } },
    ]
  : [
      { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
      { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
      { name: 'webkit', use: { ...devices['Desktop Safari'] } },
      { name: 'Mobile Chrome', use: { ...devices['Pixel 7'] } },
      { name: 'Mobile Safari', use: { ...devices['iPhone 14'] } },
    ];

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  projects,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
