import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import type { Role, User } from '@data/users';

/** /login: "Sign in as" a role (Supplier also picks an organisation), then Continue. */
export class LoginPage extends BasePage {
  protected readonly path = '/login';

  readonly roleSelect: Locator;
  /** Shown only when the role is Supplier. */
  readonly supplierOrganisationSelect: Locator;
  /** The choices offered by "Supplier organisation". */
  readonly supplierOrganisationOptions: Locator;
  /** Any blank, "none" or "Select…" choice among them. */
  readonly emptySupplierOrganisationOptions: Locator;
  readonly continueButton: Locator;
  readonly registerOrganisationLink: Locator;
  readonly releaseLabel: Locator;

  constructor(page: Page) {
    super(page);
    this.roleSelect = page.getByRole('combobox', { name: 'Sign in as' });
    this.supplierOrganisationSelect = page.getByRole('combobox', { name: 'Supplier organisation' });
    this.supplierOrganisationOptions = this.supplierOrganisationSelect.getByRole('option');
    this.emptySupplierOrganisationOptions = this.supplierOrganisationOptions.filter({
      hasText: /^\s*(none|select\b.*|choose\b.*|please\b.*|[-–—]+)?\s*$/i,
    });
    this.continueButton = page.getByRole('button', { name: 'Continue' });
    this.registerOrganisationLink = page.getByRole('link', { name: 'Register your organisation' });
    this.releaseLabel = page.getByText(/^Release \d/);
  }

  async selectRole(role: Role): Promise<void> {
    await this.roleSelect.selectOption(role);
  }

  async loginAs(user: User): Promise<void> {
    await this.roleSelect.selectOption(user.role);
    if (user.supplierOrganisation) {
      await this.supplierOrganisationSelect.selectOption(user.supplierOrganisation);
    }
    await this.continueButton.click();
  }
}
