import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** /app/pr: the "Purchase requisitions" register (Budget Holder and Procurement; it lists submitted requisitions only). */
export class RegisterPage extends BasePage {
  protected readonly path = '/app/pr';

  /** Table rows (the header row included). */
  readonly rows: Locator;

  constructor(page: Page) {
    super(page);
    this.rows = page.getByRole('main').getByRole('table').getByRole('row');
  }

  /** The table row whose text contains the title (table rows only, so the hidden mobile card is not matched). */
  row(title: string): Locator {
    return this.rows.filter({ hasText: title });
  }

  /** The row's record link ("PR-2026-nnnn"). */
  recordLink(title: string): Locator {
    return this.row(title).getByRole('link', { name: /^PR-/ });
  }

  async openRecord(title: string): Promise<void> {
    await this.recordLink(title).click();
  }
}
