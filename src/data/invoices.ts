/**
 * Seeded invoicing data for IVC-02 (Atlantic Crew Mobility, see test-cases/_exploration/2026-12-15-high-priority-flows.md).
 * IVC-02 is read-only: the duplicate number is refused and nothing changes. It breaks if the order to invoice is
 * ever invoiced for real, so no other test may invoice it.
 */
export const duplicateInvoice = {
  /** At "Goods received", waiting for an invoice. */
  orderToInvoice: 'PO-REQ-2026-1055',
  /** Already invoiced with `existingInvoiceNumber`. */
  invoicedOrder: 'PO-REQ-2026-1082',
  existingInvoiceNumber: 'INV-1082',
  unitPrice: '58',
} as const;
