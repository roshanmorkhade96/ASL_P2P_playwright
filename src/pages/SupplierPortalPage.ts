import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { detailRow } from './components/DetailList';

/** /supplier: the supplier portal, where the Supplier role lands after signing in ("Overview"). */
export class SupplierPortalPage extends BasePage {
  protected readonly path = '/supplier';

  readonly sideNavigation: Locator;
  readonly signOutButton: Locator;
  readonly tabs: Locator;
  readonly orders: Locator;

  /** "Supplier · Acknowledge PO": "Response" is a native select without an accessible name (the page's only combobox). */
  readonly responseSelect: Locator;
  /** "Expected Date of Delivery" (DD-MM-YYYY); its accessible name is the placeholder. */
  readonly expectedDeliveryDate: Locator;
  readonly acknowledgeButton: Locator;
  readonly printOrderLink: Locator;
  /** "Supplier · Submit invoice": "Invoice number" has the placeholder "INV-REQ-2026-<digits>" as its name. */
  readonly invoiceNumber: Locator;
  /** First invoice line's "Quantity invoiced" (the number boxes have no accessible name; single-line orders only). */
  readonly quantityInvoiced: Locator;
  /** First invoice line's "Unit price (€)". */
  readonly unitPrice: Locator;
  readonly submitInvoiceButton: Locator;

  constructor(page: Page) {
    super(page);
    this.sideNavigation = page.getByRole('navigation');
    this.signOutButton = page.getByRole('banner').getByRole('button', { name: 'Sign out' });
    this.tabs = page.getByRole('main').getByRole('tab');
    this.orders = page.getByRole('main').getByRole('table');

    const main = page.getByRole('main');
    this.responseSelect = main.getByRole('combobox');
    this.expectedDeliveryDate = main.getByRole('textbox', { name: 'DD-MM-YYYY' });
    this.acknowledgeButton = main.getByRole('button', { name: 'Acknowledge PO' });
    this.printOrderLink = main.getByRole('link', { name: 'View / print purchase order' });
    this.invoiceNumber = main.getByRole('textbox', { name: /^INV-REQ-2026-\d+$/ });
    this.quantityInvoiced = main.getByRole('spinbutton').first();
    this.unitPrice = main.getByRole('spinbutton').nth(1);
    this.submitInvoiceButton = main.getByRole('button', { name: 'Submit invoice' });
  }

  /** The signed-in organisation's name in the sidebar, above the menu (the top bar repeats it). */
  organisationName(name: string): Locator {
    return this.page
      .getByRole('complementary')
      .filter({ has: this.page.getByRole('navigation') })
      .getByText(name, { exact: true });
  }

  /** A side-menu entry, e.g. "My purchase orders" (the portal's menu entries are buttons, not links). */
  /** Text on the printed purchase order (`/print/po/REQ-…`, opened with `printOrderLink`); the page has no landmark. */
  printedOrderText(text: string | RegExp): Locator {
    return this.page.getByText(text).first();
  }

  /** A status shown on the order page, e.g. "Goods received". */
  statusChip(status: string): Locator {
    return this.page.getByRole('main').getByText(status, { exact: true }).first();
  }

  menuItem(name: string): Locator {
    return this.sideNavigation.getByRole('button', { name });
  }

  /** An order tab by its label, e.g. "To acknowledge" (the count after it is ignored). */
  tab(name: string): Locator {
    return this.page.getByRole('main').getByRole('tab', { name: new RegExp(`^${name}\\b`) });
  }

  /** The order's table row on "My purchase orders" / "My invoices", by PO number (rows have no links; click the row). */
  orderRow(poNumber: string): Locator {
    return this.page.getByRole('main').getByRole('row', { name: new RegExp(poNumber) });
  }

  async openOrder(poNumber: string): Promise<void> {
    await this.orderRow(poNumber).click();
  }

  /** A "label / value" pair of the order page, e.g. `field('Current owner')`; assert with `toContainText`. */
  field(label: string): Locator {
    return detailRow(this.page.getByRole('main'), label);
  }

  /** Acknowledge an order: choose the response (the default "Accept order" is kept when omitted), date, click. */
  async acknowledge(expectedDate: string, response?: string): Promise<void> {
    if (response) await this.responseSelect.selectOption(response);
    await this.expectedDeliveryDate.fill(expectedDate);
    await this.acknowledgeButton.click();
  }

  /** Fill the first invoice line and click "Submit invoice". */
  async submitInvoice(invoiceNumber: string, unitPrice: number | string): Promise<void> {
    await this.invoiceNumber.fill(invoiceNumber);
    await this.unitPrice.fill(String(unitPrice));
    await this.submitInvoiceButton.click();
  }

  async openMenuItem(name: string): Promise<void> {
    await this.menuItem(name).click();
  }

  async signOut(): Promise<void> {
    await this.signOutButton.click();
  }
}
