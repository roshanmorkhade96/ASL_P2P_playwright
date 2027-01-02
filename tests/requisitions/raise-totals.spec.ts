// spec: test-cases/requisitions/raise.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';
import { ddmmyyyy } from '@utils/dates';
import { uniqueTitle } from '@utils/titles';

test.describe('Raising a requisition', () => {
  test(
    'RQN-13 quantity sets the line and requisition totals',
    { tag: '@creates-data' },
    async ({ loggedIn, requisitionPage }) => {
      // Starting point: "New purchase requisition" dialog open and filled in (UK entity, Office & consumables, Desk, quantity 1).
      const title = uniqueTitle('quantity');
      await loggedIn.shell.newRequisitionButton.click();
      await loggedIn.requisitionForm.fill(recipes.ukDesk, title, ddmmyyyy(45));

      // 1. Change the line's "Qty" to 3.
      await loggedIn.requisitionForm.setQty(0, 3);

      // 2. Click "Save draft". A toast reads "Requisition saved as draft" with "The draft is saved in your tasks."
      await loggedIn.requisitionForm.saveDraft();
      await expect(loggedIn.toast('Requisition saved as draft')).toContainText('The draft is saved in your tasks.');

      // 3. Open the requisition from "My requests" (status "Draft", next step "Submit →").
      await expect(loggedIn.row(title)).toContainText('Draft');
      await expect(loggedIn.row(title)).toContainText('Submit →');
      await loggedIn.openRecord(title);
      await requisitionPage.expectLoaded();

      // Expected: the line reads "3 ea · EMA-ADM · category 620100", "£581.20 each", line total "£1,743.60".
      await expect(requisitionPage.itemsSection).toContainText('3 ea · EMA-ADM · category 620100');
      await expect(requisitionPage.itemsSection).toContainText('£581.20 each');
      await expect(requisitionPage.itemsSection).toContainText('£1,743.60');
      // The total at the top equals that line total. (A "Total" row is shown only with two or more lines; this record has one.)
      await expect(requisitionPage.headerTotal).toHaveText('£1,743.60');
    },
  );

  test(
    'RQN-17 save draft creates a Draft visible only to the raiser',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, registerPage }) => {
      // Starting point: "New purchase requisition" dialog open and completely filled in (UK entity, Office & consumables, Desk).
      const title = uniqueTitle('draft');
      await loggedIn.shell.newRequisitionButton.click();
      await loggedIn.requisitionForm.fill(recipes.ukDesk, title, ddmmyyyy(45));

      // 1. Click "Save draft" (do not submit). Read the toast.
      await loggedIn.requisitionForm.saveDraft();
      await expect(loggedIn.toast('Requisition saved as draft')).toContainText('The draft is saved in your tasks.');

      // 2. Open "My requests" and find the draft: status "Draft", next step "Submit →", tab "Pending your action".
      await expect(loggedIn.tab('Pending your action')).toHaveAttribute('aria-selected', 'true');
      await expect(loggedIn.row(title)).toContainText('Draft');
      await expect(loggedIn.row(title)).toContainText('Submit →');

      // 3. Click "Sign out", sign in as "Budget Holder" and look for the draft in "My tasks" (tab "All") and in "Purchase requisitions".
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.heading).toHaveText('My tasks');
      await loggedIn.openTab('All');
      // Wait until the list has loaded (a data row exists) before asserting the draft is absent.
      await expect(loggedIn.worklist.getByRole('row').nth(1)).toBeVisible();
      await expect(loggedIn.row(title)).toHaveCount(0);

      await loggedIn.shell.navLink('Purchase requisitions').click();
      await registerPage.expectLoaded();
      await expect(registerPage.rows.nth(1)).toBeVisible();
      await expect(registerPage.row(title)).toHaveCount(0);
    },
  );
});
