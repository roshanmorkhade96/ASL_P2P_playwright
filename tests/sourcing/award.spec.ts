// spec: test-cases/sourcing/award.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';
import { suppliers, offeredSuppliers, notOfferedSuppliers } from '@data/suppliers';

test.describe('Sourcing and award', () => {
  test(
    'SRC-03 a supplier that has not completed onboarding or bank verification is not offered',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // Starting point: Requester on "My requests".
      await expect(loggedIn.heading).toHaveText('My requests');

      // 1. Click "New purchase requisition" ... 16 x MacBook Pro 14" (M4) (€39,200.00). Click "Submit request".
      const { recordId } = await flows.raiseAndSwitch(recipes.macBook16, users.budgetHolder);

      // 2. Sign in as "Budget Holder", open the requisition, choose "Budgeted" and click "Approve".
      await flows.approveAsBudgetHolder(recordId, 'Budgeted');
      await expect(requisitionPage.toast('Requisition approved')).toBeVisible();

      // 3. Sign in as "Procurement", open the requisition (panel "Procurement · Select supplier").
      await flows.signInAs(users.procurement);
      await flows.openRecord(recordId);
      await expect(requisitionPage.statusChip('In Ordering')).toBeVisible();
      await expect(requisitionPage.procurementPanel('Procurement · Select supplier')).toBeVisible();

      // 4. Open the dropdown "Select supplier" and read every supplier offered. Do not choose one.
      await requisitionPage.supplierCombobox.click();
      await expect(requisitionPage.supplierOptions).toHaveText([...offeredSuppliers]);
      for (const name of notOfferedSuppliers) {
        await expect(requisitionPage.supplierOptions.filter({ hasText: name })).toHaveCount(0);
      }
      // The "Select supplier" button stays disabled until a supplier is chosen; nothing is awarded.
      await expect(requisitionPage.selectSupplierButton).toBeDisabled();
      await expect(requisitionPage.statusChip('In Ordering')).toBeVisible();
    },
  );

  test(
    'SRC-08 issue the purchase order',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage, supplierPortalPage }) => {
      test.slow();

      // Starting point: Requester on "My requests".
      await expect(loggedIn.heading).toHaveText('My requests');

      // 1. Click "New purchase requisition" ... 16 x MacBook Pro 14" (M4) (€39,200.00). Click "Submit request" and note the requisition number.
      const { recordId } = await flows.raiseAndSwitch(recipes.macBook16, users.budgetHolder);
      const poNumber = `PO-${recordId}`;

      // 2. Sign in as "Budget Holder", open the requisition, choose "Budgeted" and click "Approve".
      await flows.approveAsBudgetHolder(recordId, 'Budgeted');
      await expect(requisitionPage.toast('Requisition approved')).toBeVisible();

      // 3. Sign in as "Procurement", open the requisition, choose "CloudDock Aviation IT" and click "Select supplier".
      await flows.signInAs(users.procurement);
      await flows.openRecord(recordId);
      await requisitionPage.selectSupplier(suppliers.cloudDock);
      await expect(requisitionPage.toast('Supplier selected')).toContainText('Now with the Procurement.');
      await expect(requisitionPage.procurementPanel('Procurement · Issue purchase order')).toBeVisible();

      // 4. Click "Issue purchase order". Read the toast, the status chip, the order number and "Current owner".
      await requisitionPage.issuePurchaseOrder();
      await expect(requisitionPage.toast('Purchase order issued')).toContainText('Now with the Supplier.');
      await expect(requisitionPage.statusChip('Processed')).toBeVisible();
      await expect(requisitionPage.statusChip(poNumber)).toBeVisible();
      await expect(requisitionPage.field('Current owner')).toContainText('Supplier');

      // 5. Sign in as "Supplier" (CloudDock Aviation IT), click "My purchase orders", find the order.
      await flows.signInAs(users.supplierCloudDock);
      await supplierPortalPage.openMenuItem('My purchase orders');
      await expect(supplierPortalPage.orderRow(poNumber)).toContainText('Awaiting acknowledgement');
    },
  );
});
