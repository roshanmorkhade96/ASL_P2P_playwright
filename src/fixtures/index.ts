import { expect } from '@playwright/test';
import { test as base } from './runtime-info';

/**
 * Import `test` and `expect` from here — never from '@playwright/test' — in every spec.
 *
 * `base` is the automatic worker fixture in ./runtime-info, which records the browser, its versions
 * and the app release into allure-results/qa-runtime.*.json for the dashboard (it never fails a test).
 *
 * Page objects are injected as fixtures so specs never call `new XxxPage(page)`. Add one entry per page
 * object below as they are written, and declare its type in `Pages`:
 *
 *   type Pages = { loginPage: LoginPage };
 *   export const test = base.extend<Pages>({
 *     loginPage: async ({ page }, use) => use(new LoginPage(page)),
 *   });
 */
export const test = base;

export { expect };
