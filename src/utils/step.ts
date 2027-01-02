import { test } from '@playwright/test';
import { logger } from './logger';

/**
 * Wraps a block in `test.step()` with console + file logging and a duration.
 * Call from inside a running test (page objects, flows, specs). Outside a test, `test.step`
 * still runs but shows no Allure step.
 *
 * ```ts
 * await step('Open the login page', async () => {
 *   await page.goto('/login');
 * });
 * ```
 */
export async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const log = logger();
  log.info(`START ${name}`);
  const started = Date.now();
  try {
    const result = await test.step(name, fn);
    log.info(`DONE  ${name} (${Date.now() - started}ms)`);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error(`FAIL  ${name} (${Date.now() - started}ms): ${message}`);
    throw err;
  }
}
