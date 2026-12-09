import type { Locator, Page } from '@playwright/test';

/**
 * Frame around every internal (Requester / Budget Holder / Procurement) page: side navigation, search and
 * Sign out. The supplier portal has its own frame: see `SupplierPortalPage`.
 */
export class AppShellComponent {
  readonly sideNavigation: Locator;
  readonly newRequisitionButton: Locator;
  readonly searchBox: Locator;
  readonly signOutButton: Locator;

  constructor(private readonly page: Page) {
    this.sideNavigation = page.getByRole('navigation');
    this.newRequisitionButton = this.sideNavigation.getByRole('button', { name: 'New purchase requisition' });
    this.searchBox = page.getByRole('banner').getByRole('textbox', { name: 'Search' });
    this.signOutButton = page.getByRole('banner').getByRole('button', { name: 'Sign out' });
  }

  /** A side-navigation link by its visible name, e.g. "My requests" (the count after it is ignored). */
  navLink(name: string): Locator {
    return this.sideNavigation.getByRole('link', { name: new RegExp(`^${name}\\b`) });
  }

  async signOut(): Promise<void> {
    await this.signOutButton.click();
  }
}
