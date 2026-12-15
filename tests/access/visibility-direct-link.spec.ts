// spec: test-cases/access/visibility.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';

test.describe('Visibility', () => {
  test.use({ user: users.procurement });

  test(
    "VIS-08 requester cannot open another person's record by editing the address",
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1. Click "New purchase requisition" ... "Meeting room video bar", quantity 1 (€2,900.00).
      // 2. Click "Submit request". Read the toast and note the record address.
      await expect(loggedIn.heading).toHaveText('My tasks');
      const raised = await flows.raiseRequisition(recipes.videoBar);
      expect(raised.toastText).toContain('Requisition approved automatically — purchase order issued');
      expect(raised.poNumber).toBeDefined();

      // 3. Click "Sign out", then sign in as "Requester".
      await flows.signInAs(users.requester);

      // 4. Type the record address and press Enter. Wait until the page has finished loading.
      await requisitionPage.gotoRecord(raised.recordId);

      // Expected: the main area shows only "You don't have access to this item."; no title, amount, status or item.
      await expect(requisitionPage.noAccessMessage).toBeVisible();
      await expect(requisitionPage.textInMain(raised.title)).toHaveCount(0);
      await expect(requisitionPage.headerTotal).toHaveCount(0);
      await expect(requisitionPage.itemsSection).toHaveCount(0);
      await expect(requisitionPage.noAccessMessage).toBeVisible();
    },
  );
});
