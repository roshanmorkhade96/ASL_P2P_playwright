import fs from 'node:fs';
import path from 'node:path';

/**
 * Runs once per `playwright test` run, before any worker starts.
 * allure-playwright adds to `allure-results` and never clears it, so without this a report would mix old and
 * new runs. Trend history is carried over separately by scripts/allure-enrich.mjs (from allure-report/history).
 *
 * Also pins a shared `QA_LOG_SESSION` so every worker's logger (`src/utils/logger.ts`) writes to
 * `logs/<session>-pid<pid>.log` under the same session folder tag.
 */
export default function globalSetup(): void {
  fs.rmSync(path.resolve(__dirname, '../../allure-results'), { recursive: true, force: true });

  if (!process.env.QA_LOG_SESSION) {
    const d = new Date();
    const pad = (n: number): string => String(n).padStart(2, '0');
    process.env.QA_LOG_SESSION =
      `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
      `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }
  fs.mkdirSync(path.resolve(__dirname, '../../logs'), { recursive: true });
}
