/**
 * Seed test for the Playwright agents (planner / generator / healer / case writer).
 * The agents run this test first to put the browser into a known starting state,
 * then explore or record from there. Keep it minimal and green.
 */
import { test, expect } from '@fixtures';

test.describe('Seed', () => {
  test('seed', async ({ loggedIn }) => {
    // Starting state: signed in as Requester, on the workspace ("My requests").
    await expect(loggedIn.heading).toHaveText('My requests');
  });
});
