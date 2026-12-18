import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test as base } from '@playwright/test';

/**
 * Records what a run really executed on, once per worker: the browser and its actual version, the Playwright, Node.js
 * and OS versions, the project's device settings, the environment, and the application's release (read from the
 * login page, one read-only request). Written to `allure-results/qa-runtime.<project>.<worker>.json`, so the QA
 * dashboard reads it from local runs and from the CI artifacts. Allure ignores the file. It never fails a test:
 * anything it cannot read is left out (the dashboard then shows "Unknown").
 */
const RESULTS_DIR = path.resolve(__dirname, '../../allure-results');

function playwrightVersion(): string | null {
  try {
    const pkg = path.resolve(__dirname, '../../node_modules/@playwright/test/package.json');
    return (JSON.parse(fs.readFileSync(pkg, 'utf8')) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

async function appRelease(baseURL: string | undefined): Promise<string | null> {
  if (!baseURL) return null;
  try {
    const res = await fetch(new URL('/login', baseURL), { signal: AbortSignal.timeout(10_000) });
    const m = (await res.text()).match(/Release\s+(\d[\w.+-]*)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export const test = base.extend<object, { runtimeInfo: void }>({
  runtimeInfo: [
    async ({ browser }, use, workerInfo) => {
      try {
        const u = workerInfo.project.use;
        const info = {
          kind: 'qa-runtime',
          v: 1,
          project: workerInfo.project.name,
          browserName: browser.browserType().name(),
          browserVersion: browser.version(),
          channel: u.channel ?? null,
          playwrightVersion: playwrightVersion(),
          nodeVersion: process.version,
          os: `${os.type()} ${os.release()} (${process.arch})`,
          viewport: u.viewport ? `${u.viewport.width}x${u.viewport.height}` : null,
          isMobile: u.isMobile ?? false,
          deviceScaleFactor: u.deviceScaleFactor ?? null,
          environment: process.env.TEST_ENV ?? 'default',
          baseUrl: u.baseURL ?? null,
          appVersion: await appRelease(u.baseURL),
          capturedAt: new Date().toISOString(),
        };
        fs.mkdirSync(RESULTS_DIR, { recursive: true });
        fs.writeFileSync(
          path.join(RESULTS_DIR, `qa-runtime.${info.project.replace(/[^\w.-]/g, '_')}.${workerInfo.workerIndex}.json`),
          JSON.stringify(info, null, 2),
        );
      } catch {
        // Metadata only: never fail or slow a run because of it.
      }
      await use();
    },
    { scope: 'worker', auto: true },
  ],
});
