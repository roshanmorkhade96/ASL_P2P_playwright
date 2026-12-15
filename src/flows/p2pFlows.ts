import type { Page } from '@playwright/test';
import type { LoginPage } from '@pages/LoginPage';
import type { WorkspacePage } from '@pages/WorkspacePage';
import type { SupplierPortalPage } from '@pages/SupplierPortalPage';
import type { RequisitionPage } from '@pages/RequisitionPage';
import type { RequisitionRecipe } from '@data/requisitions';
import { users, type User } from '@data/users';
import { ddmmyyyy } from '@utils/dates';
import { uniqueTitle } from '@utils/titles';

/** What `raiseRequisition` returns. */
export interface RaisedRequisition {
  /** The unique title the requisition was created with ("QA auto HH:MM <label> xxxx"). */
  title: string;
  /** `REQ-2026-nnnn`, the record's address id (the PR number is "PR-2026-nnnn" with the same digits). */
  recordId: string;
  /** `PO-REQ-2026-nnnn`: only when the requisition was approved on submission (the toast names it). */
  poNumber?: string;
  /** Text of the toast shown after the submit / save. */
  toastText: string;
}

export interface RaiseOptions {
  /** true (default): "Submit request"; false: "Save draft". */
  submit?: boolean;
}

/**
 * Multi-role flows. They only perform actions (no assertions): specs assert. Sign-in is per tab (sessionStorage),
 * so switching role signs out and signs in again in the same tab.
 */
export class P2PFlows {
  /** Record ids left waiting for the Budget Holder; the `cleanup` fixture declines them after the test. */
  readonly leftWaiting: string[] = [];

  constructor(
    private readonly page: Page,
    private readonly loginPage: LoginPage,
    private readonly workspacePage: WorkspacePage,
    private readonly supplierPortalPage: SupplierPortalPage,
    private readonly requisitionPage: RequisitionPage,
  ) {}

  /**
   * Signs in as `user`: signs out first when somebody is signed in, otherwise opens the login page. Lands on the
   * workspace (internal roles) or the supplier portal (Supplier) and returns when the landing URL is reached.
   */
  async signInAs(user: User): Promise<void> {
    const signOut = this.page.getByRole('banner').getByRole('button', { name: 'Sign out' });
    if (await signOut.isVisible()) {
      await signOut.click();
    } else {
      await this.loginPage.goto();
    }
    await this.loginPage.roleSelect.waitFor();
    await this.loginPage.loginAs(user);
    await (user.role === 'Supplier' ? this.supplierPortalPage.expectLoaded() : this.workspacePage.expectLoaded());
  }

  /**
   * As the signed-in internal user: opens "New purchase requisition", fills it from the recipe with a unique title
   * and a "Required by" 45 days ahead, then submits (or saves a draft). Waits for the dialog to close and reads the
   * record id (and the PO number when the toast names one).
   */
  async raiseRequisition(recipe: RequisitionRecipe, options: RaiseOptions = {}): Promise<RaisedRequisition> {
    const { submit = true } = options;
    const form = this.workspacePage.requisitionForm;
    const title = uniqueTitle(recipe.label);

    await this.workspacePage.shell.newRequisitionButton.click();
    await form.fill(recipe, title, ddmmyyyy(45));
    await (submit ? form.submit() : form.saveDraft());
    await form.dialog.waitFor({ state: 'hidden' });

    const toastText = await this.workspacePage.toast(/\S/).first().innerText();
    const poNumber = toastText.match(/PO-REQ-\d{4}-\d+/)?.[0];
    // A drafts / in-progress row appears on the "All" tab; some roles have no such tab, then the first tab lists it.
    const allTab = this.workspacePage.tab('All');
    if ((await allTab.count()) > 0) await allTab.click();
    const recordId = await this.workspacePage.recordId(title);
    return { title, recordId, poNumber, toastText };
  }

  /** `raiseRequisition`, then `signInAs(next)`. */
  async raiseAndSwitch(recipe: RequisitionRecipe, next: User, options: RaiseOptions = {}): Promise<RaisedRequisition> {
    const raised = await this.raiseRequisition(recipe, options);
    await this.signInAs(next);
    return raised;
  }

  /** Opens the record page by its address and waits for the title heading. */
  async openRecord(recordId: string): Promise<void> {
    await this.requisitionPage.gotoRecord(recordId);
    await this.requisitionPage.heading.waitFor();
  }

  /** As the signed-in Budget Holder: opens the record, chooses the classification and approves. */
  async approveAsBudgetHolder(
    recordId: string,
    classification: 'Budgeted' | 'Not budgeted' = 'Budgeted',
    comment?: string,
  ): Promise<void> {
    await this.openRecord(recordId);
    await this.requisitionPage.approveAs(classification, comment);
  }

  /** Remember a record that is left waiting for the Budget Holder, so the `cleanup` fixture declines it. */
  trackForCleanup(recordId: string): void {
    this.leftWaiting.push(recordId);
  }

  /**
   * Teardown helper used by the `cleanup` fixture: signs in as the Budget Holder and declines every tracked
   * record that still offers "Decline" ("Not budgeted", comment "QA automated cleanup"). Never throws.
   */
  async declineLeftWaiting(): Promise<void> {
    if (this.leftWaiting.length === 0 || process.env.QA_CLEANUP === '0') return;
    try {
      await this.signInAs(users.budgetHolder);
      for (const recordId of this.leftWaiting.splice(0)) {
        try {
          await this.openRecord(recordId);
          // A record that already moved on (approved, declined) has no Decline button: nothing to clean up.
          const waiting = await this.requisitionPage.declineButton.waitFor({ timeout: 3_000 }).then(
            () => true,
            () => false,
          );
          if (!waiting) continue;
          await this.requisitionPage.declineAs('Not budgeted', 'QA automated cleanup');
          await this.requisitionPage.toast('Requisition declined').first().waitFor();
        } catch (error) {
          console.warn(`QA cleanup: could not decline ${recordId}: ${String(error)}`);
        }
      }
    } catch (error) {
      console.warn(`QA cleanup failed: ${String(error)}`);
    }
  }
}
