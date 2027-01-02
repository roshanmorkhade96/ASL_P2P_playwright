// spec: test-cases/supplier/acknowledgement.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';
import { ddmmyyyy, printedDate } from '@utils/dates';

test.describe('Purchase order acknowledgement', () => {
  test(
    'ACK-02 a different supplier does not see the order',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, supplierPortalPage }) => {
      test.slow();

      // Starting point: Requester on "My requests".
      await expect(loggedIn.heading).toHaveText('My requests');

      // 1. Click "New purchase requisition" ... "Meeting room video bar" x 1 (€2,900.00). Click "Submit request". Note the order number in the toast.
      const raised = await flows.raiseRequisition(recipes.videoBar);
      expect(raised.poNumber).toBeTruthy();
      const poNumber = raised.poNumber!;
      expect(raised.toastText).toContain('CloudDock Aviation IT');

      // 2. Click "Sign out". Sign in as "Supplier" with the organisation "AerLynx Cargo Systems".
      await flows.signInAs(users.supplierAerLynx);

      // 3. On "Overview" and then on "My purchase orders" (tab "All orders") look for the noted order number.
      await supplierPortalPage.openMenuItem('My purchase orders');
      await supplierPortalPage.tab('All orders').click();
      // Wait until the list has loaded (a data row exists) before asserting the order is absent.
      await expect(supplierPortalPage.orders.getByRole('row').nth(1)).toBeVisible();
      await expect(supplierPortalPage.orderRow(poNumber)).toHaveCount(0);

      // 4. Click "Sign out", sign in as "Supplier" with "CloudDock Aviation IT" and look for the same order number.
      await flows.signInAs(users.supplierCloudDock);
      await supplierPortalPage.openMenuItem('My purchase orders');
      await expect(supplierPortalPage.orderRow(poNumber)).toContainText('Awaiting acknowledgement');
    },
  );

  test(
    'ACK-06 accept with a valid future date',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, supplierPortalPage }) => {
      test.slow();

      // Starting point: Requester on "My requests".
      await expect(loggedIn.heading).toHaveText('My requests');

      // 1. Click "New purchase requisition" ... "Meeting room video bar" x 1 (€2,900.00). Click "Submit request" and note the order number.
      const raised = await flows.raiseRequisition(recipes.videoBar);
      expect(raised.poNumber).toBeTruthy();
      const poNumber = raised.poNumber!;

      // 2. Click "Sign out". Sign in as "Supplier" (CloudDock Aviation IT), open "My purchase orders" and open the order.
      await flows.signInAs(users.supplierCloudDock);
      await supplierPortalPage.openMenuItem('My purchase orders');
      await expect(supplierPortalPage.orderRow(poNumber)).toContainText('Acknowledge PO →');
      await supplierPortalPage.openOrder(poNumber);

      // 3. Leave "Response" on "Accept order", type a date two weeks from today and click "Acknowledge PO".
      await supplierPortalPage.acknowledge(ddmmyyyy(14));
      await expect(supplierPortalPage.toast('Purchase order acknowledged')).toContainText('Now with the Receiver.');

      // 4. Read the order page and the row on "My purchase orders". Then open the printed purchase order.
      await expect(supplierPortalPage.field('Current owner')).toContainText('Receiver');
      await expect(supplierPortalPage.acknowledgeButton).toHaveCount(0);

      await supplierPortalPage.openMenuItem('My purchase orders');
      await expect(supplierPortalPage.orderRow(poNumber)).toContainText('Acknowledged');
      await expect(supplierPortalPage.orderRow(poNumber)).toContainText('Awaiting Receiver');

      await supplierPortalPage.openOrder(poNumber);
      await supplierPortalPage.printOrderLink.click();
      await expect(supplierPortalPage.printedOrderText('Expected date of delivery')).toBeVisible();
      await expect(supplierPortalPage.printedOrderText(printedDate(14))).toBeVisible();
      await expect(
        supplierPortalPage.printedOrderText('Confirmed by the supplier when accepting the order'),
      ).toBeVisible();
    },
  );
});
