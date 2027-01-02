// spec: test-cases/approvals/budget.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';

test.describe('Budget Holder budget classification', () => {
  test(
    'BUD-04 approve is not possible without a classification',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1. Raise and submit "QA auto <HH:MM> approve disabled": MacBook Pro 14" (M4), Qty 16 (€39,200.00).
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);

      // 2. Click "Sign out" and sign in as "Budget Holder". On "My tasks", open the requisition (next step "Approve →").
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();

      // 3. In the panel "Budget Holder · Approve", without choosing a classification, look at the buttons.
      await expect(requisitionPage.budgetHolderPanel).toBeVisible();
      await expect(requisitionPage.approveButton).toBeDisabled();
      await expect(requisitionPage.declineButton).toBeDisabled();
      await expect(requisitionPage.returnButton).toBeEnabled();

      // 4. Choose "Budgeted" under "Budget classification" and look at the "Approve" button again. Do not press it.
      await requisitionPage.classify('Budgeted');
      await expect(requisitionPage.approveButton).toBeEnabled();

      // Expected: the record does not move.
      await expect(requisitionPage.statusChip('Waiting for Approval')).toBeVisible();
      await loggedIn.shell.navLink('My tasks').click();
      await expect(loggedIn.tab('Pending your action')).toHaveAttribute('aria-selected', 'true');
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');
    },
  );
});
