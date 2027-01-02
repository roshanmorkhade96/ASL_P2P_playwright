// spec: test-cases/auth/sign-in.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { routes } from '@data/routes';

test.describe('Sign-in, roles and navigation', () => {
  test('SGN-01 Requester lands on My requests with a minimal sidebar', async ({ loginPage, workspacePage }) => {
    // 1. Choose "Requester" in "Sign in as". 2. Click "Continue".
    await loginPage.goto();
    await loginPage.loginAs(users.requester);

    await expect(workspacePage.heading).toHaveText('My requests');
    await expect(workspacePage.shell.navLinks).toHaveText([/^My requests/]);
    await expect(workspacePage.shell.navButtons).toHaveText(['New purchase requisition']);
  });

  test('SGN-02 Budget Holder lands on My tasks with the approver sidebar', async ({ loginPage, workspacePage }) => {
    // 1. Choose "Budget Holder" in "Sign in as". 2. Click "Continue".
    await loginPage.goto();
    await loginPage.loginAs(users.budgetHolder);

    await expect(workspacePage.heading).toHaveText('My tasks');
    await expect(workspacePage.shell.navLinks).toHaveText([/^My tasks/, /^My requests/, /^Purchase requisitions/]);
    await expect(workspacePage.shell.navButtons).toHaveText(['New purchase requisition', 'Out of office']);
  });

  test('SGN-03 Procurement lands on My tasks with extra registers', async ({ loginPage, workspacePage }) => {
    // 1. Choose "Procurement" in "Sign in as". 2. Click "Continue".
    await loginPage.goto();
    await loginPage.loginAs(users.procurement);

    await expect(workspacePage.heading).toHaveText('My tasks');
    await expect(workspacePage.shell.navLinks).toHaveText([
      /^My tasks/,
      /^My requests/,
      /^Purchase requisitions/,
      /^Purchase orders/,
      /^Contracts/,
      /^Suppliers/,
    ]);
    await expect(workspacePage.shell.navButtons).toHaveText(['New purchase requisition']);
  });

  test('SGN-04 Supplier organisation is filled in already; Continue signs in', async ({
    loginPage,
    supplierPortalPage,
  }) => {
    // 1. Choose "Supplier" in "Sign in as".
    await loginPage.goto();
    await loginPage.selectRole('Supplier');

    // 2. Read "Supplier organisation" without changing it.
    await expect(loginPage.supplierOrganisationSelect).toHaveValue(/.+/);

    // 3. Click "Continue".
    await loginPage.continueButton.click();
    await supplierPortalPage.expectLoaded();
    await expect(supplierPortalPage.heading).toHaveText('Overview');
  });

  test('SGN-05 Supplier lands on the supplier portal, not the internal app', async ({
    loginPage,
    supplierPortalPage,
    workspacePage,
  }) => {
    // 1-3. Choose "Supplier", choose the organisation, click "Continue".
    await loginPage.goto();
    await loginPage.loginAs(users.supplier);

    await supplierPortalPage.expectLoaded();
    await expect(supplierPortalPage.heading).toHaveText('Overview');
    await expect(workspacePage.shell.navLink('My tasks')).toHaveCount(0);
    await expect(workspacePage.shell.navLink('Purchase requisitions')).toHaveCount(0);
    await expect(workspacePage.shell.navLink('My requests')).toHaveCount(0);
  });

  test('SGN-06 Requester typing /app/po is redirected to the landing page', async ({ loggedIn }) => {
    // 1. Type /app/po in the address bar and press Enter.
    await loggedIn.navigateTo(routes.po);

    await loggedIn.expectLoaded();
    await expect(loggedIn.heading).toHaveText('My requests');
  });

  test('SGN-07 Requester typing /app/suppliers is redirected to the landing page', async ({ loggedIn }) => {
    // 1. Type /app/suppliers in the address bar and press Enter.
    await loggedIn.navigateTo(routes.suppliers);

    await loggedIn.expectLoaded();
    await expect(loggedIn.heading).toHaveText('My requests');
  });

  test.describe('as Budget Holder', () => {
    test.use({ user: users.budgetHolder });

    test('SGN-08 Budget Holder can open /app/pr', async ({ loggedIn, page }) => {
      // 1. Type /app/pr in the address bar and press Enter.
      await loggedIn.navigateTo(routes.pr);

      await expect(page).toHaveURL(new RegExp(`${routes.pr}(\\?.*)?$`));
      await expect(loggedIn.heading).toHaveText('Purchase requisitions');
    });

    test('SGN-09 Session survives a page reload', async ({ loggedIn }) => {
      // 1. Press F5 to reload the page.
      await loggedIn.reload();

      await loggedIn.expectLoaded();
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.shell.signOutButton).toBeVisible();
    });
  });

  test('SGN-10 A second browser tab asks for sign-in', async ({ loggedIn, secondTabLoginPage }) => {
    // 1. Open a second browser tab and go to the same site.
    await secondTabLoginPage.navigateTo(routes.workspace);

    await secondTabLoginPage.expectLoaded();
    await expect(secondTabLoginPage.roleSelect).toBeVisible();
    await expect(loggedIn.heading).toHaveText('My requests');
    await expect(loggedIn.shell.signOutButton).toBeVisible();
  });

  test('SGN-11 Sign out returns to /login and Back does not reopen the workspace', async ({ loggedIn, loginPage }) => {
    // 1. Click the sign-out icon at the top right.
    await loggedIn.shell.signOut();
    await loginPage.expectLoaded();

    // 2. Press the browser Back button.
    await loginPage.goBack();
    await loginPage.expectLoaded();
    await expect(loginPage.roleSelect).toBeVisible();
    await expect(loggedIn.shell.signOutButton).toHaveCount(0);
  });

  test('SGN-12 Theme choice survives a reload', async ({ loggedIn }) => {
    // 1. Click the "Switch to dark mode" button in the top bar.
    await loggedIn.shell.toggleTheme();
    await expect(loggedIn.shell.switchToLightModeButton).toBeVisible();

    // 2. Reload the page.
    await loggedIn.reload();
    await expect(loggedIn.shell.switchToLightModeButton).toBeVisible();
    await expect(loggedIn.shell.switchToDarkModeButton).toHaveCount(0);
  });

  test('SGN-13 Supplier typing /app/workspace is sent back to the supplier portal', async ({
    supplierLoggedIn,
    workspacePage,
  }) => {
    // 1. Type /app/workspace in the address bar and press Enter.
    await supplierLoggedIn.navigateTo(routes.workspace);

    await supplierLoggedIn.expectLoaded();
    await expect(supplierLoggedIn.heading).toHaveText('Overview');
    await expect(workspacePage.shell.navLink('My tasks')).toHaveCount(0);
  });
});
