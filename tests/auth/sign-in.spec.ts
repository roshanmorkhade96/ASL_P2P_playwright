// spec: test-cases/auth/sign-in.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { suppliers } from '@data/suppliers';
import { routes } from '@data/routes';

test.describe('Sign-in and session', () => {
  test('AUTH-01 Requester lands on "My requests"', async ({ loginPage, workspacePage }) => {
    await loginPage.goto();

    // 1. In "Sign in as", choose "Requester — Cargo Operations Lead".
    // 2. Click "Continue".
    await loginPage.loginAs(users.requester);

    await workspacePage.expectLoaded();
    await expect(workspacePage.heading).toHaveText('My requests');
    await expect(workspacePage.shell.signedInRole('Requester')).toBeVisible();
  });

  test('AUTH-02 Budget Holder lands on "My tasks"', async ({ loginPage, workspacePage }) => {
    await loginPage.goto();

    // 1. In "Sign in as", choose "Budget Holder — Belgium Station Director".
    // 2. Click "Continue".
    await loginPage.loginAs(users.budgetHolder);

    await workspacePage.expectLoaded();
    await expect(workspacePage.heading).toHaveText('My tasks');
    await expect(workspacePage.shell.signedInRole('Budget Holder')).toBeVisible();
  });

  test('AUTH-03 Procurement lands on "My tasks"', async ({ loginPage, workspacePage }) => {
    await loginPage.goto();

    // 1. In "Sign in as", choose "Procurement — Strategic Sourcing Manager".
    // 2. Click "Continue".
    await loginPage.loginAs(users.procurement);

    await workspacePage.expectLoaded();
    await expect(workspacePage.heading).toHaveText('My tasks');
    await expect(workspacePage.shell.signedInRole('Procurement')).toBeVisible();
  });

  test('AUTH-04 Supplier signs in for an organisation and lands on the supplier portal', async ({
    isMobile,
    loginPage,
    supplierPortalPage,
  }) => {
    test.skip(isMobile, 'The side menu is a drawer on phones; the case does not describe that flow.');

    await loginPage.goto();

    // 1. In "Sign in as", choose "Supplier — Supplier Account Manager".
    // 2. In "Supplier organisation", choose "AerLynx Cargo Systems".
    // 3. Click "Continue".
    await loginPage.loginAs(users.supplierAerLynx);

    await supplierPortalPage.expectLoaded();
    await expect(supplierPortalPage.heading).toHaveText('Overview');
    await expect(supplierPortalPage.organisationName(suppliers.aerLynx)).toBeVisible();
    await expect(supplierPortalPage.menuItem('Overview')).toBeVisible();
    await expect(supplierPortalPage.menuItem('My purchase orders')).toBeVisible();
    await expect(supplierPortalPage.menuItem('My invoices')).toBeVisible();
    await expect(supplierPortalPage.menuItem('My profile & registration')).toBeVisible();
  });

  test('AUTH-05 Supplier cannot continue without a supplier organisation', async ({ loginPage }) => {
    await loginPage.goto();

    // 1. In "Sign in as", choose "Supplier — Supplier Account Manager".
    await loginPage.selectRole('Supplier');

    // 2. Open "Supplier organisation" and look for an empty or "none" choice.
    await expect(loginPage.supplierOrganisationSelect).toBeVisible();
    // Wait for the list to load before counting empty choices.
    await expect(loginPage.supplierOrganisationOptions).toContainText([suppliers.aerLynx]);

    // 3. If there is one, select it and click "Continue".
    // There is none: one organisation is always preselected. A new empty choice fails the test.
    await expect(loginPage.emptySupplierOrganisationOptions).toHaveCount(0);
    await expect(loginPage.supplierOrganisationSelect).toHaveValue(/\S/);
  });

  test('AUTH-06 closing the tab ends the session', async ({ loginPage, workspacePage, secondTabLoginPage }) => {
    await loginPage.goto();

    // 1. Sign in as "Requester" and note the address of the "My requests" page.
    await loginPage.loginAs(users.requester);
    await workspacePage.expectLoaded();
    await expect(workspacePage.heading).toHaveText('My requests');

    // 2. Close the browser tab.
    await workspacePage.close();

    // 3. Open a new tab and go to the address noted in step 1.
    await secondTabLoginPage.navigateTo(routes.workspace);

    await secondTabLoginPage.expectLoaded();
    await expect(secondTabLoginPage.roleSelect).toBeVisible();
  });

  test('AUTH-07 two tabs can hold different roles without mixing', async ({
    isMobile,
    loginPage,
    workspacePage,
    secondTabLoginPage,
    secondTabWorkspacePage,
  }) => {
    test.skip(isMobile, 'The side menu is a drawer on phones; the case does not describe that flow.');

    // 1. In tab 1, open the login page and sign in as "Requester".
    await loginPage.goto();
    await loginPage.loginAs(users.requester);
    await workspacePage.expectLoaded();

    // 2. In tab 2, open the login page and sign in as "Budget Holder".
    await secondTabLoginPage.goto();
    await secondTabLoginPage.loginAs(users.budgetHolder);
    await secondTabWorkspacePage.expectLoaded();

    await expect(workspacePage.shell.signedInRole('Requester')).toBeVisible();
    await expect(workspacePage.heading).toHaveText('My requests');
    await expect(secondTabWorkspacePage.shell.signedInRole('Budget Holder')).toBeVisible();
    await expect(secondTabWorkspacePage.heading).toHaveText('My tasks');

    // 3. Return to tab 1 and click "My requests".
    await workspacePage.shell.navLink('My requests').click();

    // 4. Return to tab 2 and click "My tasks".
    await secondTabWorkspacePage.shell.navLink('My tasks').click();

    await expect(workspacePage.shell.signedInRole('Requester')).toBeVisible();
    await expect(workspacePage.heading).toHaveText('My requests');
    await expect(secondTabWorkspacePage.shell.signedInRole('Budget Holder')).toBeVisible();
    await expect(secondTabWorkspacePage.heading).toHaveText('My tasks');
  });
});
