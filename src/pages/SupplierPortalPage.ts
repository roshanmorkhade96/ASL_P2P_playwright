import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** /supplier: the supplier portal, where the Supplier role lands after signing in ("Overview"). */
export class SupplierPortalPage extends BasePage {
  protected readonly path = '/supplier';

  readonly sideNavigation: Locator;
  readonly signOutButton: Locator;
  readonly tabs: Locator;
  readonly orders: Locator;

  constructor(page: Page) {
    super(page);
    this.sideNavigation = page.getByRole('navigation');
    this.signOutButton = page.getByRole('banner').getByRole('button', { name: 'Sign out' });
    this.tabs = page.getByRole('main').getByRole('tab');
    this.orders = page.getByRole('main').getByRole('table');
  }

  /** A side-menu entry, e.g. "My purchase orders" (the portal's menu entries are buttons, not links). */
  menuItem(name: string): Locator {
    return this.sideNavigation.getByRole('button', { name });
  }

  /** An order tab by its label, e.g. "To acknowledge" (the count after it is ignored). */
  tab(name: string): Locator {
    return this.page.getByRole('main').getByRole('tab', { name: new RegExp(`^${name}\\b`) });
  }

  async openMenuItem(name: string): Promise<void> {
    await this.menuItem(name).click();
  }

  async signOut(): Promise<void> {
    await this.signOutButton.click();
  }
}
