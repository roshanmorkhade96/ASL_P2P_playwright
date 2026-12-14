import fs from 'node:fs';
import path from 'node:path';

/**
 * Runs once per `playwright test` run, before any worker starts.
 * allure-playwright adds to `allure-results` and never clears it, so without this a report would mix old and
 * new runs. Trend history is carried over separately by scripts/allure-enrich.mjs (from allure-report/history).
 */
export default function globalSetup(): void {
  fs.rmSync(path.resolve(__dirname, '../../allure-results'), { recursive: true, force: true });
}
