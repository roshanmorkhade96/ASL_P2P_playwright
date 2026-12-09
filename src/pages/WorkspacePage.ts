import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { AppShellComponent } from './components/AppShellComponent';

/** /app/workspace: where every role lands after signing in ("My requests" or "My tasks"). */
export class WorkspacePage extends BasePage {
  protected readonly path = '/app/workspace';

  readonly shell: AppShellComponent;
  readonly tabs: Locator;
  readonly worklist: Locator;

  constructor(page: Page) {
    super(page);
    this.shell = new AppShellComponent(page);
    this.tabs = page.getByRole('main').getByRole('tab');
    this.worklist = page.getByRole('main').getByRole('table');
  }

  /** A worklist tab by its label, e.g. "Pending your action" (the count after it is ignored). */
  tab(name: string): Locator {
    return this.page.getByRole('main').getByRole('tab', { name: new RegExp(`^${name}\\b`) });
  }

  async openTab(name: string): Promise<void> {
    await this.tab(name).click();
  }
}
