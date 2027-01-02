// spec: test-cases/approvals/routing.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';

test.describe('Budget Holder approval', () => {
  test(
    'APR-06 Budget Holder approval sends the request to Procurement',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1. Click "New purchase requisition", fill it (MacBook Pro 14" qty 16, €39,200.00), click "Submit request" and note the number.
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);
      expect(raised.toastText).toContain('Requisition submitted for approval');

      // 2. Click "Sign out" and sign in as "Budget Holder". On "My tasks" open the requisition (next step "Approve →").
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();

      // 3. Under "Budget classification" choose "Budgeted" and click "Approve". The toast reads "Requisition approved" with "Approved as budgeted."
      await requisitionPage.approveAs('Budgeted');
      await expect(requisitionPage.toast('Requisition approved')).toContainText('Approved as budgeted.');

      // 4. Read the status chip and "Current owner" on the record.
      await expect(requisitionPage.statusChip('In Ordering')).toBeVisible();
      await expect(requisitionPage.field('Current owner')).toContainText('Procurement');
      // The classification tag "Budgeted" (statusChip matches any exact text in the record's main area).
      await expect(requisitionPage.statusChip('Budgeted')).toBeVisible();
      await expect(requisitionPage.approveButton).toHaveCount(0);
    },
  );

  test(
    'APR-14 a second approval attempt by the same role is refused',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage, registerPage }) => {
      test.slow();

      // 1. Click "New purchase requisition", fill it (MacBook Pro 14" qty 16, €39,200.00), click "Submit request" and note the number.
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);

      // 2. Click "Sign out" and sign in as "Budget Holder". On "My tasks" open the requisition, choose "Budgeted" and click "Approve".
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await requisitionPage.approveAs('Budgeted');
      await expect(requisitionPage.toast('Requisition approved')).toContainText('Approved as budgeted.');
      await expect(requisitionPage.statusChip('In Ordering')).toBeVisible();

      // 3. Go back (browser Back), then reopen the requisition from "Purchase requisitions" in the side menu. Look for "Approve", "Return for changes" and "Decline".
      await requisitionPage.goBack();
      await loggedIn.shell.navLink('Purchase requisitions').click();
      await registerPage.expectLoaded();
      await registerPage.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.statusChip('In Ordering')).toBeVisible();
      await expect(requisitionPage.field('Current owner')).toContainText('Procurement');
      await expect(requisitionPage.budgetHolderPanel).toHaveCount(0);
      await expect(requisitionPage.approveButton).toHaveCount(0);
      await expect(requisitionPage.returnButton).toHaveCount(0);
      await expect(requisitionPage.declineButton).toHaveCount(0);

      // 4. Open "My tasks" and look for the requisition under "Pending your action".
      await loggedIn.shell.navLink('My tasks').click();
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.tab('Pending your action')).toHaveAttribute('aria-selected', 'true');
      await expect(loggedIn.row(raised.title)).toHaveCount(0);
    },
  );
});
