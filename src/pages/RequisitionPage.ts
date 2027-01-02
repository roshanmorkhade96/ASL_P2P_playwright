import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { RequisitionFormComponent } from './components/RequisitionFormComponent';
import { detailRow } from './components/DetailList';

export type Classification = 'Budgeted' | 'Not budgeted';

/** /app/pr/REQ-2026-nnnn: one requisition's record page, with the action panel of whichever role is signed in. */
export class RequisitionPage extends BasePage {
  protected readonly path = '/app/pr';

  private readonly main: Locator;

  /** "You don't have access to this item." (also flashes for a moment while any record loads). */
  readonly noAccessMessage: Locator;
  /** The first money text on the page: the total next to the title. */
  readonly headerTotal: Locator;
  readonly itemsSection: Locator;
  readonly historySection: Locator;
  readonly editRequisitionButton: Locator;
  readonly submitRequestButton: Locator;
  /** The "Edit PR-2026-nnnn" dialog. */
  readonly editForm: RequisitionFormComponent;

  /** Requester on a returned record. */
  readonly returnedPanel: Locator;
  /** "Reason: <budget holder's comment>" inside the returned panel. */
  readonly returnedReason: Locator;
  readonly replyBox: Locator;
  readonly resubmitButton: Locator;

  /** Budget Holder panel "Budget Holder · Approve" (also what Procurement sees while covering). */
  readonly budgetHolderPanel: Locator;
  readonly budgetedRadio: Locator;
  readonly notBudgetedRadio: Locator;
  readonly commentBox: Locator;
  readonly approveButton: Locator;
  readonly returnButton: Locator;
  readonly declineButton: Locator;

  /** Procurement panel "Procurement · Select supplier", then "Procurement · Issue purchase order". */
  readonly supplierCombobox: Locator;
  readonly supplierOptions: Locator;
  readonly selectSupplierButton: Locator;
  readonly issuePurchaseOrderButton: Locator;
  readonly viewPurchaseOrderLink: Locator;

  constructor(page: Page) {
    super(page);
    this.main = page.getByRole('main');
    this.noAccessMessage = this.main.getByText("You don't have access to this item.");
    this.headerTotal = this.main.getByText(/^[€£][\d,]+\.\d{2}$/).first();
    // Sections have no role/label in the app (approved exception, Gate 2 2026-12-15); switch to data-testid when available.
    const section = (heading: string): Locator =>
      // oxlint-disable-next-line pom/no-css-or-xpath-locator
      this.main.locator('section').filter({ has: page.getByRole('heading', { name: heading }) });
    this.itemsSection = section('Items requested');
    this.historySection = section('History');
    this.editRequisitionButton = this.main.getByRole('button', { name: 'Edit requisition' });
    this.submitRequestButton = this.main.getByRole('button', { name: 'Submit request' });
    this.editForm = new RequisitionFormComponent(page, /^Edit PR-/);

    this.returnedPanel = this.main.getByText('Budget Holder returned your requisition for changes');
    this.returnedReason = this.main.getByRole('paragraph').filter({ hasText: /^\s*Reason:/ });
    this.replyBox = this.main.getByRole('textbox', { name: /^Reply to Budget Holder/ });
    this.resubmitButton = this.main.getByRole('button', { name: 'Resubmit' });

    // The approval panel: found by its classification radio, so it also matches when Procurement approves under
    // out-of-office cover (the panel title then differs from "Budget Holder · Approve").
    this.budgetHolderPanel = this.main
      .getByRole('complementary')
      .filter({ has: page.getByRole('radio', { name: 'Budgeted', exact: true }) });
    this.budgetedRadio = this.budgetHolderPanel.getByRole('radio', { name: 'Budgeted', exact: true });
    this.notBudgetedRadio = this.budgetHolderPanel.getByRole('radio', { name: 'Not budgeted', exact: true });
    this.commentBox = this.budgetHolderPanel.getByRole('textbox', { name: /^Required to return or decline/ });
    this.approveButton = this.budgetHolderPanel.getByRole('button', { name: 'Approve', exact: true });
    this.returnButton = this.budgetHolderPanel.getByRole('button', { name: 'Return for changes' });
    this.declineButton = this.budgetHolderPanel.getByRole('button', { name: 'Decline', exact: true });

    this.supplierCombobox = this.main.getByRole('combobox', { name: 'Select supplier' });
    this.supplierOptions = page.getByRole('listbox', { name: 'Select supplier' }).getByRole('option');
    this.selectSupplierButton = this.main.getByRole('button', { name: 'Select supplier', exact: true });
    this.issuePurchaseOrderButton = this.main.getByRole('button', { name: 'Issue purchase order' });
    this.viewPurchaseOrderLink = this.main.getByRole('link', { name: 'View / print purchase order' });
  }

  /** The status chip (e.g. "Waiting for Approval", "Processed", "In Ordering"): the first exact match on the page. */
  statusChip(status: string): Locator {
    return this.main.getByText(status, { exact: true }).first();
  }

  /** A "label / value" pair of the record, e.g. `field('Current owner')`; assert with `toContainText`. */
  field(label: string): Locator {
    return detailRow(this.main, label);
  }

  /** A line of the Budget Holder panel's budget sub-panel, e.g. `budgetLine('This requisition')`. */
  budgetLine(label: string): Locator {
    return detailRow(this.budgetHolderPanel, label);
  }

  /** Procurement's action panel by its title: "Procurement · Select supplier" or "Procurement · Issue purchase order". */
  procurementPanel(title: string): Locator {
    return this.main.getByRole('complementary').filter({ hasText: title });
  }

  /** Any text inside the main area, e.g. the record title (to check it is not shown). No role exists for it. */
  textInMain(text: string): Locator {
    return this.main.getByText(text);
  }

  /** The record's own address: `/app/pr/REQ-2026-nnnn`. */
  async gotoRecord(recordId: string): Promise<void> {
    await this.page.goto(`/app/pr/${recordId}`);
  }

  /** On a record page (the base check looks for the list address). */
  override async expectLoaded(): Promise<void> {
    await expect(this.page).toHaveURL(/\/app\/pr\/REQ-\d{4}-\d+/);
  }

  /** Budget Holder: choose the classification, optionally comment, click "Approve". */
  async approveAs(classification: Classification, comment?: string): Promise<void> {
    await this.classify(classification);
    if (comment) await this.commentBox.fill(comment);
    await this.approveButton.click();
  }

  /** Budget Holder: type the comment (if any) and click "Return for changes" (no classification needed). */
  async returnWith(comment?: string): Promise<void> {
    if (comment) await this.commentBox.fill(comment);
    await this.returnButton.click();
  }

  /** Budget Holder: choose the classification, type the comment and click "Decline". */
  async declineAs(classification: Classification, comment: string): Promise<void> {
    await this.classify(classification);
    await this.commentBox.fill(comment);
    await this.declineButton.click();
  }

  async classify(classification: Classification): Promise<void> {
    await (classification === 'Budgeted' ? this.budgetedRadio : this.notBudgetedRadio).click();
  }

  /** Procurement: pick a supplier from the dropdown and click "Select supplier". */
  async selectSupplier(name: string): Promise<void> {
    await this.supplierCombobox.click();
    await this.page
      .getByRole('listbox', { name: 'Select supplier' })
      .getByRole('option', { name, exact: true })
      .click();
    await this.selectSupplierButton.click();
  }

  /** Procurement: after a supplier is selected, click "Issue purchase order". */
  async issuePurchaseOrder(): Promise<void> {
    await this.issuePurchaseOrderButton.click();
  }

  /** Requester on a returned record: optionally reply, click "Resubmit". */
  async resubmit(reply?: string): Promise<void> {
    if (reply) await this.replyBox.fill(reply);
    await this.resubmitButton.click();
  }
}
