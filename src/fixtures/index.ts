import { test as base, expect } from '@playwright/test';
import { LoginPage } from '@pages/LoginPage';
import { WorkspacePage } from '@pages/WorkspacePage';
import { SupplierPortalPage } from '@pages/SupplierPortalPage';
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
  /** Login page in a second browser tab of the same context (sessionStorage is per tab). */
  secondTabLoginPage: LoginPage;
  supplierPortalPage: SupplierPortalPage;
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
  secondTabLoginPage: async ({ context }, use) => use(new LoginPage(await context.newPage())),
  workspacePage: async ({ page }, use) => use(new WorkspacePage(page)),
  supplierPortalPage: async ({ page }, use) => use(new SupplierPortalPage(page)),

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
