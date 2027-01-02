// spec: test-cases/approvals/return-decline.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';

test.describe('Return and decline', () => {
  test(
    'RET-01 return is refused without a comment',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1. Raise and submit "QA auto <HH:MM> return no comment": MacBook Pro 14" (M4), Qty 16 (€39,200.00).
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);

      // 2. Click "Sign out" and sign in as "Budget Holder". On "My tasks" open the requisition (next step "Approve →").
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();

      // 3. Leave the "Comment" box empty and click "Return for changes".
      await expect(requisitionPage.returnButton).toBeEnabled();
      await requisitionPage.returnWith();

      // Expected: a toast refuses the return, the status is unchanged and the request is still pending.
      await expect(requisitionPage.toast('Add a comment before returning the request.')).toBeVisible();
      await expect(requisitionPage.statusChip('Waiting for Approval')).toBeVisible();

      await loggedIn.shell.navLink('My tasks').click();
      await expect(loggedIn.tab('Pending your action')).toHaveAttribute('aria-selected', 'true');
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');
    },
  );

  test(
    'RET-05 editing a returned request below €25,000 recalculates the tier and auto-approves',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1. Raise and submit "QA auto <HH:MM> return then smaller": MacBook Pro 14" (M4), Qty 16 (€39,200.00).
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);

      // 2. Sign in as "Budget Holder", open the requisition, comment "Please reduce the quantity", "Return for changes".
      await flows.signInAs(users.budgetHolder);
      await flows.openRecord(raised.recordId);
      await requisitionPage.returnWith('Please reduce the quantity');
      await expect(requisitionPage.toast('Requisition returned to the requester')).toBeVisible();

      // 3. Sign in as "Requester". The row shows "Returned for changes" and "Resubmit →". Open the requisition.
      await flows.signInAs(users.requester);
      await loggedIn.openTab('All');
      await expect(loggedIn.row(raised.title)).toContainText('Returned for changes');
      await expect(loggedIn.row(raised.title)).toContainText('Resubmit →');
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.returnedPanel).toBeVisible();
      await expect(requisitionPage.returnedReason).toContainText('Please reduce the quantity');

      // 4. Click "Edit requisition". Change "Qty" from 16 to 8 (€19,600.00) and click "Save and resubmit".
      await requisitionPage.editRequisitionButton.click();
      await expect(requisitionPage.editForm.dialog).toBeVisible();
      await requisitionPage.editForm.setQty(0, 8);
      await requisitionPage.editForm.saveAndResubmit();

      // 5. Read the toast, then the record page.
      const toast = requisitionPage.toast('Requisition approved automatically — purchase order issued');
      await expect(toast).toBeVisible();
      await expect(toast).toContainText('Approved on submission, no approver required.');
      await expect(toast).toContainText('issued to CloudDock Aviation IT.');
      await expect(requisitionPage.statusChip('Processed')).toBeVisible();
      await expect(requisitionPage.headerTotal).toHaveText('€19,600.00');
      await expect(requisitionPage.field('Current owner')).toContainText('Supplier');
      await expect(requisitionPage.historySection).toContainText('Resubmit');
    },
  );

  test(
    'RET-11 status reads Cancelled on the record and in the Budget Holder register',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage, registerPage }) => {
      test.slow();

      // 1. Raise and submit "QA auto <HH:MM> decline": MacBook Pro 14" (M4), Qty 16 (€39,200.00).
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);

      // 2. As "Budget Holder" open the requisition, choose "Not budgeted", comment "Not needed this year", "Decline".
      await flows.signInAs(users.budgetHolder);
      await flows.openRecord(raised.recordId);
      await requisitionPage.declineAs('Not budgeted', 'Not needed this year');
      const toast = requisitionPage.toast('Requisition declined');
      await expect(toast).toBeVisible();
      await expect(toast).toContainText('Declined; classified as not budgeted.');

      // 3. Read the status chip on the record, then open "Purchase requisitions" and read the row's "Status".
      await expect(requisitionPage.statusChip('Cancelled')).toBeVisible();
      await loggedIn.shell.navLink('Purchase requisitions').click();
      await registerPage.expectLoaded();
      await expect(registerPage.row(raised.title)).toContainText('Cancelled');
      await expect(registerPage.row(raised.title)).toContainText('Not budgeted');
    },
  );

  test(
    'RET-11 requester sees Cancelled, not Declined, in the list and the history (known defect)',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.fail(
        true,
        'Known app defect (release 0.1.3): the Requester list "Next step" and History say "Declined" instead of Cancelled',
      );
      test.slow();

      // 1. Raise and submit "QA auto <HH:MM> decline": MacBook Pro 14" (M4), Qty 16 (€39,200.00).
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);

      // 2. As "Budget Holder" open the requisition, choose "Not budgeted", comment "Not needed this year", "Decline".
      await flows.signInAs(users.budgetHolder);
      await flows.openRecord(raised.recordId);
      await requisitionPage.declineAs('Not budgeted', 'Not needed this year');
      await expect(requisitionPage.toast('Requisition declined')).toBeVisible();

      // 4. Sign in as "Requester", open "My requests" (tab "All") and read the row's "Status" and "Next step".
      await flows.signInAs(users.requester);
      await loggedIn.openTab('All');
      await expect(loggedIn.row(raised.title)).toContainText('Cancelled');
      await expect(loggedIn.row(raised.title)).not.toContainText('Declined');

      // Open the record and read its "History".
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.statusChip('Cancelled')).toBeVisible();
      await expect(requisitionPage.historySection).not.toContainText('Declined');
    },
  );
});
