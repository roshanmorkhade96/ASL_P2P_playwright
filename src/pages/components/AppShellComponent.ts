import type { Locator, Page } from '@playwright/test';
import type { Role } from '@data/users';

/**
 * Frame around every internal (Requester / Budget Holder / Procurement) page: side navigation, search and
 * Sign out. The supplier portal has its own frame: see `SupplierPortalPage`.
 */
export class AppShellComponent {
  readonly sideNavigation: Locator;
  readonly newRequisitionButton: Locator;
  readonly searchBox: Locator;
  readonly signOutButton: Locator;
  readonly navLinks: Locator;
  readonly navButtons: Locator;
  readonly switchToDarkModeButton: Locator;
  readonly switchToLightModeButton: Locator;

  constructor(private readonly page: Page) {
    this.sideNavigation = page.getByRole('navigation');
    this.newRequisitionButton = this.sideNavigation.getByRole('button', { name: 'New purchase requisition' });
    this.searchBox = page.getByRole('banner').getByRole('textbox', { name: 'Search' });
    this.signOutButton = page.getByRole('banner').getByRole('button', { name: 'Sign out' });
    this.navLinks = this.sideNavigation.getByRole('link');
    this.navButtons = this.sideNavigation.getByRole('button');
    this.switchToDarkModeButton = page.getByRole('banner').getByRole('button', { name: 'Switch to dark mode' });
    this.switchToLightModeButton = page.getByRole('banner').getByRole('button', { name: 'Switch to light mode' });
  }

  /** Clicks whichever theme button is shown. */
  async toggleTheme(): Promise<void> {
    await this.switchToDarkModeButton.or(this.switchToLightModeButton).click();
  }

  /** A side-navigation link by its visible name, e.g. "My requests" (the count after it is ignored). */
  navLink(name: string): Locator {
    return this.sideNavigation.getByRole('link', { name: new RegExp(`^${name}\\b`) });
  }

  /** The signed-in role shown as plain text in the top bar. */
  signedInRole(role: Role): Locator {
    return this.page.getByRole('banner').getByText(role, { exact: true });
  }

  async signOut(): Promise<void> {
    await this.signOutButton.click();
  }
}
