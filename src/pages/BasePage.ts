import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Common behaviour shared by every page object.
 * Rule: page objects expose *intent* (methods) and *locators* (readonly props).
 * Assertions about business outcomes belong in specs, not here.
 */
export abstract class BasePage {
  /** Relative path of the page, resolved against `baseURL`. */
  protected abstract readonly path: string;

  /** The page's main (level 1) heading, e.g. "My requests". */
  readonly heading: Locator;

  constructor(protected readonly page: Page) {
    this.heading = page.getByRole('heading', { level: 1 });
  }

  async goto(): Promise<void> {
    await this.page.goto(this.path);
  }

  /** Types an address (same site) and presses Enter. */
  async navigateTo(path: string): Promise<void> {
    await this.page.goto(path);
  }

  async reload(): Promise<void> {
    await this.page.reload();
  }

  async goBack(): Promise<void> {
    await this.page.goBack();
  }

  /** Closes this browser tab. */
  async close(): Promise<void> {
    await this.page.close();
  }

  /**
   * A toast (a `role="status"` box holding a title and a description) whose text contains `text`.
   * Toasts disappear after a few seconds: assert right after the action that raised them.
   */
  toast(text: string | RegExp): Locator {
    return this.page.getByRole('status').filter({ hasText: text });
  }

  /** URL ends with this page's path, optionally followed by a query string (e.g. `?tab=all`). */
  async expectLoaded(): Promise<void> {
    await expect(this.page).toHaveURL(new RegExp(`${this.escape(this.path)}(\\?.*)?$`));
  }

  private escape(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
