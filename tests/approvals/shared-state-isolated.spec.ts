// spec: test-cases/approvals/budget.md, test-cases/approvals/out-of-office.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';

// These cases change figures and settings that everybody sees (budget panel, out of office), so the
// `chromium-isolated` project runs them alone, after the main run.
test.describe('Shared-state cases (run alone)', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'BUD-03 approving moves the value from pending to committed',
    { tag: ['@creates-data', '@isolated'] },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();
      const value = 39_200;
      const tolerance = 100; // the panel rounds to 0.1k

      // 1. Click "New purchase requisition" ... MacBook Pro 14" (M4), "Qty" 16 (€39,200.00).
      // 2. Click "Submit request". The toast reads "Requisition submitted for approval" with "Now with the Budget Holder."
      const raised = await flows.raiseRequisition(recipes.macBook16);
      flows.trackForCleanup(raised.recordId);
      expect(raised.toastText).toContain('Requisition submitted for approval');
      expect(raised.toastText).toContain('Now with the Budget Holder.');

      // 3. Sign out, sign in as "Budget Holder". On "My tasks" read "Pending" and the IT remaining figure.
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.budgetPanel).toContainText('Pending');
      const before = await loggedIn.readBudget();

      // 4. Open the requisition, choose "Budgeted" and click "Approve". The toast reads "Requisition approved" / "Approved as budgeted."
      await flows.openRecord(raised.recordId);
      await requisitionPage.approveAs('Budgeted');
      await expect(loggedIn.toast('Requisition approved')).toContainText('Approved as budgeted.');

      // 5. Return to "My tasks" and read the "Pending" figure and the IT line again.
      await loggedIn.shell.navLink('My tasks').click();
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.budgetPanel).toContainText('Pending');
      const after = await loggedIn.readBudget();

      // Expected: "Pending" and the IT remaining figure have each fallen by €39,200 (shown as 39.2k).
      expect(before.pending - after.pending).toBeGreaterThanOrEqual(value - tolerance);
      expect(before.pending - after.pending).toBeLessThanOrEqual(value + tolerance);
      expect(before.remaining.IT - after.remaining.IT).toBeGreaterThanOrEqual(value - tolerance);
      expect(before.remaining.IT - after.remaining.IT).toBeLessThanOrEqual(value + tolerance);
    },
  );

  test.describe('Out of office cover', () => {
    // Out of office is one setting for everybody: never leave it on, even when the test fails part-way.
    test.afterEach(async ({ flows, workspacePage }) => {
      await flows.signInAs(users.budgetHolder);
      const label = await workspacePage.outOfOfficeButton.innerText();
      if (/\bOn\b/.test(label)) {
        await workspacePage.openOutOfOffice();
        await workspacePage.outOfOfficeDialog.end();
        await expect(workspacePage.toast('Welcome back')).toBeVisible();
      }
    });

    test(
      'OOO-06 procurement approves under cover and the record moves on',
      { tag: ['@creates-data', '@isolated'] },
      async ({ loggedIn, flows, requisitionPage }) => {
        test.setTimeout(120_000);

        // 1. Raise a requisition: MacBook Pro 14" (M4), "Qty" 16 (€39,200.00), "Submit request".
        const raised = await flows.raiseRequisition(recipes.macBook16);
        flows.trackForCleanup(raised.recordId);

        // 2. Sign out and sign in as "Budget Holder". Click "Out of office" in the side menu.
        await flows.signInAs(users.budgetHolder);
        await loggedIn.openOutOfOffice();

        // 3. Choose "Procurement" under "Who will cover for you?" and click "Turn on out of office".
        await loggedIn.outOfOfficeDialog.turnOn('Procurement');
        await expect(loggedIn.toast('Out of office set')).toContainText('Procurement will cover your work until');
        await expect(loggedIn.outOfOfficeButton).toHaveText(/Out of office\s*On/);

        // 4. Sign in as "Procurement". Read the notice at the top, then open the requisition.
        await flows.signInAs(users.procurement);
        await expect(loggedIn.coveringBanner).toBeVisible();
        await flows.openRecord(raised.recordId);

        // 5. In "Budget Holder · Approve" choose "Budgeted" and click "Approve".
        await requisitionPage.approveAs('Budgeted');
        await expect(loggedIn.toast('Requisition approved')).toContainText('Approved as budgeted.');

        // 6. Read the status, "Current owner" and "History" on the record.
        await expect(requisitionPage.statusChip('In Ordering')).toBeVisible();
        await expect(requisitionPage.field('Current owner')).toContainText('Procurement');
        await expect(requisitionPage.historySection).toContainText('On behalf of the Budget Holder');

        // 7. Sign in as "Budget Holder". Click "Change or end", then "I'm back — end out of office".
        await flows.signInAs(users.budgetHolder);
        await loggedIn.changeOrEndButton.click();
        await loggedIn.outOfOfficeDialog.end();
        await expect(loggedIn.toast('Welcome back')).toContainText('Your work comes straight to you again.');
        await expect(loggedIn.outOfOfficeButton).not.toHaveText(/\bOn\b/);
      },
    );
  });
});
