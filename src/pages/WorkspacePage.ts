import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { AppShellComponent } from './components/AppShellComponent';
import { RequisitionFormComponent } from './components/RequisitionFormComponent';
import { OutOfOfficeDialog } from './components/OutOfOfficeDialog';
import { parseThousands } from '@utils/money';

/** What the budget panel on "My tasks" shows, in whole euros (the panel rounds to 0.1k, so figures are +-50). */
export interface BudgetFigures {
  pending: number;
  /** "Remaining" per category, e.g. `{ IT: 250200 }` (only categories shown in thousands). */
  remaining: Record<string, number>;
}

/** /app/workspace: where every role lands after signing in ("My requests" or "My tasks"). */
export class WorkspacePage extends BasePage {
  protected readonly path = '/app/workspace';

  readonly shell: AppShellComponent;
  readonly tabs: Locator;
  readonly worklist: Locator;
  /** The "New purchase requisition" dialog (open it with `shell.newRequisitionButton`). */
  readonly requisitionForm: RequisitionFormComponent;
  readonly outOfOfficeDialog: OutOfOfficeDialog;
  /** Side-menu button; reads "Out of office" or "Out of office On". */
  readonly outOfOfficeButton: Locator;
  readonly outOfOfficeBanner: Locator;
  readonly changeOrEndButton: Locator;
  /** Procurement while covering the Budget Holder. */
  readonly coveringBanner: Locator;
  /** The budget panel on the right of the Budget Holder's / Procurement's "My tasks". */
  readonly budgetPanel: Locator;

  constructor(page: Page) {
    super(page);
    this.shell = new AppShellComponent(page);
    this.tabs = page.getByRole('main').getByRole('tab');
    this.worklist = page.getByRole('main').getByRole('table');
    this.requisitionForm = new RequisitionFormComponent(page, /^New purchase requisition$/);
    this.outOfOfficeDialog = new OutOfOfficeDialog(page);
    this.outOfOfficeButton = this.shell.sideNavigation.getByRole('button', { name: /^Out of office/ });
    this.outOfOfficeBanner = page.getByRole('main').getByText(/You're out of office until/);
    this.changeOrEndButton = page.getByRole('main').getByRole('button', { name: 'Change or end' });
    this.coveringBanner = page.getByRole('main').getByText(/You're covering for Budget Holder until/);
    // The left sidebar is also a complementary, so scope to main.
    this.budgetPanel = page.getByRole('main').getByRole('complementary');
  }

  /** A worklist tab by its label, e.g. "Pending your action" (the count after it is ignored). */
  tab(name: string): Locator {
    return this.page.getByRole('main').getByRole('tab', { name: new RegExp(`^${name}\\b`) });
  }

  async openTab(name: string): Promise<void> {
    await this.tab(name).click();
  }

  /** The table row whose text contains the title (table rows only, so the hidden mobile card is not matched). */
  row(title: string): Locator {
    return this.worklist.getByRole('row').filter({ hasText: title });
  }

  /** The row's record link ("PR-2026-nnnn"). */
  recordLink(title: string): Locator {
    return this.row(title).getByRole('link', { name: /^PR-/ });
  }

  /** The record id (`REQ-2026-nnnn`) of the row with this title, read from its link. */
  async recordId(title: string): Promise<string> {
    const href = await this.recordLink(title).getAttribute('href');
    const id = href?.match(/REQ-\d{4}-\d+/)?.[0];
    if (!id) throw new Error(`No record link found for "${title}" (href: ${href})`);
    return id;
  }

  async openRecord(title: string): Promise<void> {
    await this.recordLink(title).click();
  }

  async openOutOfOffice(): Promise<void> {
    await this.outOfOfficeButton.click();
  }

  /**
   * Reads the budget panel: "Pending" and each category's "Remaining" (e.g. "IT €250.2k / €600.0k").
   * Parsed from the panel's text so a markup change does not break it. The panel is shared by everybody.
   */
  async readBudget(): Promise<BudgetFigures> {
    const text = await this.budgetPanel.innerText();
    const pending = parseThousands(text.match(/Pending\s*(€[\d.,]+\s*[km]?)/i)?.[1]);
    const remaining: Record<string, number> = {};
    for (const match of text.matchAll(/([A-Za-z&][A-Za-z& ]*?)\s*([-−]?€[-−]?[\d.,]+\s*k)\s*\/\s*€[\d.,]+\s*[km]/g)) {
      remaining[match[1].trim()] = parseThousands(match[2]);
    }
    return { pending, remaining };
  }
}
