import type { Locator, Page } from '@playwright/test';

/** The "Out of office" dialog (Budget Holder: side menu "Out of office", or the banner's "Change or end"). */
export class OutOfOfficeDialog {
  readonly dialog: Locator;
  /** "Who will cover for you?": a native select without an accessible name; the only combobox in the dialog. */
  readonly coverSelect: Locator;
  readonly turnOnButton: Locator;
  readonly cancelButton: Locator;
  /** Shown only while out of office is on ("Change or end"). */
  readonly endButton: Locator;

  constructor(page: Page) {
    this.dialog = page.getByRole('dialog', { name: 'Out of office' });
    this.coverSelect = this.dialog.getByRole('combobox');
    this.turnOnButton = this.dialog.getByRole('button', { name: 'Turn on out of office' });
    this.cancelButton = this.dialog.getByRole('button', { name: 'Cancel' });
    this.endButton = this.dialog.getByRole('button', { name: "I'm back — end out of office" });
  }

  /** Chooses who covers (e.g. 'Procurement') and turns it on, keeping the default dates (today + a week). */
  async turnOn(cover: string): Promise<void> {
    await this.coverSelect.selectOption(cover);
    await this.turnOnButton.click();
  }

  async end(): Promise<void> {
    await this.endButton.click();
  }
}
