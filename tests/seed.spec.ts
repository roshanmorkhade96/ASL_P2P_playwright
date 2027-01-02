/**
 * Seed test for the Playwright agents (planner / generator / healer / case writer).
 * The agents run this first to put the browser into a known starting state, then explore or record from there.
 * Keep it minimal and green.
 *
 * Starting state: the login page, signed out. The app has no password — sign-in is "Sign in as" (a role,
 * plus a "Supplier organisation" for suppliers) then "Continue" — so each scenario signs in as the role it
 * needs. The role lives in sessionStorage, so there is no saved login to reuse between tests.
 *
 * This file exists so the agents can pass `seedFile: "tests/seed.spec.ts"` to `planner_setup_page` and
 * `generator_setup_page`. Without it those tools write their own placeholder, which imports from
 * '@playwright/test' and breaks the @fixtures convention.
 *
 * It asserts on the page, not on a locator: specs must not contain raw selectors (see CLAUDE.md), and there
 * is no LoginPage object yet to own one.
 */
import { test, expect } from '@fixtures';

test.describe('Seed', () => {
  test('seed', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveURL(/\/login$/);
  });
});
