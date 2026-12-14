import { defineConfig, devices } from '@playwright/test';
import './src/config/env';

const CI = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  // Clears allure-results at the start of each run (see the file).
  globalSetup: './src/config/global-setup.ts',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  workers: CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [
    [CI ? 'github' : 'list'],
    ['html', { open: 'never' }],
    ['junit', { outputFile: 'reports/junit.xml' }],
    // Requirement -> case -> test -> result, per browser: reports/traceability.md
    ['./scripts/traceability-reporter.mjs', { outputFile: 'reports/traceability.md' }],
    // Allure results -> `npm run allure:generate` (labels from test-cases/** are added by scripts/allure-enrich.mjs).
    [
      'allure-playwright',
      {
        resultsDir: 'allure-results',
        detail: false,
        suiteTitle: false,
        environmentInfo: {
          'Base URL': process.env.BASE_URL ?? 'https://p2p.dnt.publicvm.com',
          Environment: process.env.TEST_ENV ?? 'default',
          'Node.js': process.version,
          OS: `${process.platform} ${process.arch}`,
        },
        categories: [
          { name: 'Assertion failures (product or test)', messageRegex: '.*expect\\(.*', matchedStatuses: ['failed'] },
          { name: 'Timeouts', messageRegex: '.*(Timeout|timed out).*', matchedStatuses: ['failed', 'broken'] },
          { name: 'Broken tests (errors outside assertions)', matchedStatuses: ['broken'] },
        ],
      },
    ],
  ],
  use: {
    baseURL: process.env.BASE_URL ?? 'https://p2p.dnt.publicvm.com',
    // The app has no test ids yet; if the developers add them, use `data-testid` -> page.getByTestId('...').
    testIdAttribute: 'data-testid',
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    // CI retries failures, so record on the retry; locally keep what failed.
    trace: CI ? 'on-first-retry' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: CI ? 'on-first-retry' : 'retain-on-failure',
  },
  // Sign-in is "pick a role, Continue" and the app keeps it in sessionStorage, which Playwright does not save
  // between tests, so there is no `setup` project: the `loggedIn` fixture signs in through the form each time.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
});
