import { defineConfig, devices } from '@playwright/test';

const port = 4178;
const baseURL = 'http://127.0.0.1:' + port;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const chromiumOptions = executablePath ? { launchOptions: { executablePath } } : {};

export default defineConfig({
  testDir: './tests',
  // The dedicated mobile matrix runs on a separate protected demo server.
  testIgnore: '**/mobile-guest.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: {
    // Dedicated loopback-only server with no live database configuration.
    command: 'npm run dev -- --host 127.0.0.1 --port ' + port + ' --strictPort',
    url: baseURL,
    env: {
      VITE_DEMO_MODE: 'true',
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    },
    reuseExistingServer: false,
    timeout: 120000,
  },
  projects: [
    {
      name: 'Desktop Chromium',
      use: { ...devices['Desktop Chrome'], ...chromiumOptions },
    },
    {
      name: 'Mobile Chromium (emulated)',
      use: { ...devices['Pixel 7'], ...chromiumOptions },
    },
    // Optional real WebKit engine coverage (install with npx playwright install webkit).
    ...(process.env.PLAYWRIGHT_WEBKIT === '1'
      ? [{ name: 'Mobile WebKit (emulated)', use: { ...devices['iPhone 14'] } }]
      : []),
  ],
});
