import { expect, type Page } from '@playwright/test';
import { test as base } from './runtime-info';
import { LoginPage } from '@pages/LoginPage';
import { WorkspacePage } from '@pages/WorkspacePage';
import { SupplierPortalPage } from '@pages/SupplierPortalPage';
import { RequisitionPage } from '@pages/RequisitionPage';
import { RegisterPage } from '@pages/RegisterPage';
import { P2PFlows } from '@flows/p2pFlows';
import { users, type User } from '@data/users';

type Options = {
  /** Internal role that `loggedIn` signs in as. Override per file or describe: `test.use({ user: users.procurement })`. */
  user: User;
  /** Supplier (and organisation) that `supplierLoggedIn` signs in as: `test.use({ supplier: { ... } })`. */
  supplier: User;
};

type Pages = {
  loginPage: LoginPage;
  workspacePage: WorkspacePage;
  /** A second browser tab of the same context, opened blank (sessionStorage is per tab). */
  secondTab: Page;
  /** Login page in the second tab. */
  secondTabLoginPage: LoginPage;
  /** Workspace page in the same second tab. */
  secondTabWorkspacePage: WorkspacePage;
  supplierPortalPage: SupplierPortalPage;
  /** A requisition's record page (/app/pr/REQ-2026-nnnn) with the role-specific action panels. */
  requisitionPage: RequisitionPage;
  /** The "Purchase requisitions" register (/app/pr). */
  registerPage: RegisterPage;
  /** Multi-role flows: sign in as another role, raise a requisition, approve as Budget Holder, ... */
  flows: P2PFlows;
  /** Automatic: after each test, declines the records tracked with `flows.trackForCleanup` (never fails the test). */
  cleanup: void;
  /** Signs in as `user` (Requester by default) and lands on the internal workspace. */
  loggedIn: WorkspacePage;
  /** Signs in as `supplier` and lands on the supplier portal ("Overview"). */
  supplierLoggedIn: SupplierPortalPage;
};

/**
 * Import `test` and `expect` from here — never from '@playwright/test' — in every spec.
 * Page objects are injected as fixtures so specs never call `new XxxPage(page)`.
 *
 * The app keeps the signed-in role in sessionStorage, which a saved storage state does not include,
 * so each test signs in through the form (two quick steps, no password).
 */
export const test = base.extend<Options & Pages>({
  user: [users.requester, { option: true }],
  supplier: [users.supplier, { option: true }],

  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  secondTab: async ({ context }, use) => use(await context.newPage()),
  secondTabLoginPage: async ({ secondTab }, use) => use(new LoginPage(secondTab)),
  secondTabWorkspacePage: async ({ secondTab }, use) => use(new WorkspacePage(secondTab)),
  workspacePage: async ({ page }, use) => use(new WorkspacePage(page)),
  supplierPortalPage: async ({ page }, use) => use(new SupplierPortalPage(page)),
  requisitionPage: async ({ page }, use) => use(new RequisitionPage(page)),
  registerPage: async ({ page }, use) => use(new RegisterPage(page)),

  flows: async ({ page, loginPage, workspacePage, supplierPortalPage, requisitionPage }, use) =>
    use(new P2PFlows(page, loginPage, workspacePage, supplierPortalPage, requisitionPage)),

  // Runs for every test (auto); does nothing unless the test called `flows.trackForCleanup(recordId)`.
  // Errors are caught inside `declineLeftWaiting`, so a failed cleanup never hides the test's own result.
  cleanup: [
    async ({ flows }, use) => {
      await use();
      await flows.declineLeftWaiting();
    },
    { auto: true, timeout: 60_000 },
  ],

  loggedIn: async ({ user, loginPage, workspacePage }, use) => {
    if (user.role === 'Supplier') {
      throw new Error(
        'Suppliers land on the supplier portal: use the `supplierLoggedIn` fixture instead of `loggedIn`.',
      );
    }
    await loginPage.goto();
    await loginPage.loginAs(user);
    await workspacePage.expectLoaded();
    await use(workspacePage);
  },

  supplierLoggedIn: async ({ supplier, loginPage, supplierPortalPage }, use) => {
    await loginPage.goto();
    await loginPage.loginAs(supplier);
    await supplierPortalPage.expectLoaded();
    await use(supplierPortalPage);
  },
});

export { expect };
