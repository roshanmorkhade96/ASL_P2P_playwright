// spec: test-cases/finance/invoice-match.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { duplicateInvoice } from '@data/invoices';

// Read-only: the refused submission changes nothing, so this runs in every browser (no @creates-data tag).
test.describe('Invoice matching', () => {
  test.use({ supplier: users.supplierAtlantic });

  test('IVC-02 duplicate invoice number is refused', async ({ supplierLoggedIn }) => {
    const { orderToInvoice, invoicedOrder, existingInvoiceNumber, unitPrice } = duplicateInvoice;

    // 1. Sign in as Supplier "Atlantic Crew Mobility" (the supplierLoggedIn fixture).
    // 2. Click "My invoices" and note the invoice number of the already invoiced order.
    await supplierLoggedIn.openMenuItem('My invoices');
    await expect(supplierLoggedIn.orderRow(invoicedOrder)).toContainText(existingInvoiceNumber);
    await expect(supplierLoggedIn.orderRow(orderToInvoice)).toContainText('Goods received');

    // 3. Open the received order, type the same invoice number, keep the quantity, type unit price 58.
    // 4. Click "Submit invoice".
    await supplierLoggedIn.openOrder(orderToInvoice);
    await supplierLoggedIn.submitInvoice(existingInvoiceNumber, unitPrice);

    // Expected: refused with a toast; the order stays at "Goods received" and "Submit invoice" is still offered.
    await expect(
      supplierLoggedIn.toast('This supplier invoice number is already linked to another commitment.'),
    ).toBeVisible();
    await expect(supplierLoggedIn.statusChip('Goods received')).toBeVisible();
    await expect(supplierLoggedIn.submitInvoiceButton).toBeVisible();
  });
});
