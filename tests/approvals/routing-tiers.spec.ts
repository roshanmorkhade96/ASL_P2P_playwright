// spec: test-cases/approvals/routing.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { recipes } from '@data/requisitions';

test.describe('Approval routing by value', () => {
  test(
    'APR-01 tier 1 (about €3,000) is approved on submission and ordered',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      // 1. Click "New purchase requisition" and fill it (video bar, qty 1, €2,900.00).
      // 2. Click "Submit request". Read the toast.
      const raised = await flows.raiseRequisition(recipes.videoBar);
      expect(raised.toastText).toContain('Requisition approved automatically — purchase order issued');
      expect(raised.toastText).toContain('Approved on submission, no approver required.');
      expect(raised.poNumber).toMatch(/^PO-REQ-\d{4}-\d+$/);
      expect(raised.toastText).toContain('issued to CloudDock Aviation IT');

      // 3. Open the new requisition from "My requests" and read the status, the order number and "History".
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.headerTotal).toHaveText('€2,900.00');
      await expect(requisitionPage.statusChip('Processed')).toBeVisible();
      // The order number carries the same digits as the PR number.
      expect(raised.poNumber).toBe(`PO-${raised.recordId}`);
      await expect(requisitionPage.statusChip(raised.poNumber!)).toBeVisible();
      await expect(requisitionPage.historySection).toContainText('Draft created');
      await expect(requisitionPage.historySection).toContainText('Submit request');
      await expect(requisitionPage.historySection).toContainText('Approved on submission, no approver required.');
      await expect(requisitionPage.historySection).not.toContainText('Budget Holder');
    },
  );

  test(
    'APR-03 exactly €25,000 is still auto-approved',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      // 1. Click "New purchase requisition" and fill it (Trade event stand, qty 2, Marketing & communications).
      // 2. Click "Submit request". Read the toast.
      const raised = await flows.raiseRequisition(recipes.exact25000);
      expect(raised.toastText).toContain('Requisition approved automatically — purchase order issued');
      expect(raised.toastText).toContain('Approved on submission, no approver required.');
      expect(raised.toastText).toContain('issued to Northlight Communications');
      expect(raised.poNumber).toMatch(/^PO-REQ-\d{4}-\d+$/);

      // 3. Open the new requisition from "My requests" and read the total, the status and the order number.
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.headerTotal).toHaveText('€25,000.00');
      await expect(requisitionPage.statusChip('Processed')).toBeVisible();
      await expect(requisitionPage.statusChip(raised.poNumber!)).toBeVisible();
    },
  );

  test(
    'APR-04 €25,000.01 goes to the Budget Holder',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1-4. Click "New purchase requisition" and fill it (three lines with fractional quantities).
      // 5. Click "Submit request". Read the toast.
      const raised = await flows.raiseRequisition(recipes.exact25000_01);
      flows.trackForCleanup(raised.recordId);
      expect(raised.toastText).toContain('Requisition submitted for approval');
      expect(raised.toastText).toContain('Now with the Budget Holder.');

      // 6. Open the new requisition from "My requests" and read the total, the status and "Current owner".
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.headerTotal).toHaveText('€25,000.01');
      await expect(requisitionPage.statusChip('Waiting for Approval')).toBeVisible();
      await expect(requisitionPage.field('Current owner')).toContainText('Budget Holder');
      // No purchase order is issued: no PO number on the record.
      await expect(requisitionPage.statusChip(`PO-${raised.recordId}`)).toHaveCount(0);
    },
  );

  test(
    'APR-12 £90,000 converts to about €105,300 and is tier 4',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, requisitionPage }) => {
      test.slow();

      // 1. Click "New purchase requisition" and fill it (UK entity, Office & consumables, Desk qty 155).
      // 2. Click "Submit request". Read the toast, then open the requisition from "My requests" and read the total.
      const raised = await flows.raiseRequisition(recipes.gbp90000);
      flows.trackForCleanup(raised.recordId);
      expect(raised.toastText).toContain('Requisition submitted for approval');
      expect(raised.toastText).toContain('Now with the Budget Holder.');
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.headerTotal).toHaveText('£90,086.00');
      await expect(requisitionPage.statusChip('Waiting for Approval')).toBeVisible();

      // 3. Click "Sign out" and sign in as "Budget Holder". On "My tasks" find the requisition and read its "Value".
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.row(raised.title)).toBeVisible();
      await expect(loggedIn.row(raised.title)).toContainText('£90,086.00');
      await expect(loggedIn.row(raised.title)).toContainText('Approve →');

      // 4. Open the requisition and read the total at the top and the sub-panel "Office & consumables budget".
      await loggedIn.openRecord(raised.title);
      await requisitionPage.expectLoaded();
      await expect(requisitionPage.headerTotal).toHaveText('£90,086.00');
      await expect(requisitionPage.budgetHolderPanel).toContainText('Office & consumables budget');
      await expect(requisitionPage.budgetLine('This requisition')).toContainText('€105,400.62');
    },
  );

  test(
    'APR-20 retrospective request over €25,000 goes to Procurement, not the Budget Holder',
    { tag: '@creates-data' },
    async ({ loggedIn, flows, registerPage }) => {
      test.slow();

      // 1. Click "New purchase requisition" and fill it (Retrospective, business reason, MacBook Pro qty 16, Attach invoice).
      // 2. Click "Submit request". Read the toast and note the requisition number.
      const raised = await flows.raiseRequisition(recipes.retrospective39200);
      expect(raised.toastText).toContain('Retrospective request sent to Procurement');
      expect(raised.toastText).toContain('Raised after the purchase. Sent to Procurement to put an order behind it.');

      // 3. On "My requests" read the row's status.
      await expect(loggedIn.row(raised.title)).toContainText('Retrospective');
      await expect(loggedIn.row(raised.title)).toContainText('In Ordering');

      // 4. Click "Sign out", sign in as "Budget Holder", open "My tasks" and look under "Pending your action" for the requisition.
      await flows.signInAs(users.budgetHolder);
      await expect(loggedIn.heading).toHaveText('My tasks');
      // The register (read-only for the Budget Holder) proves the record exists and the data has loaded.
      await loggedIn.shell.navLink('Purchase requisitions').click();
      await registerPage.expectLoaded();
      await expect(registerPage.row(raised.title)).toBeVisible();
      await loggedIn.shell.navLink('My tasks').click();
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.tab('Pending your action')).toHaveAttribute('aria-selected', 'true');
      await expect(loggedIn.row(raised.title)).toHaveCount(0);

      // 5. Click "Sign out", sign in as "Procurement", open "My tasks" and look for the requisition.
      await flows.signInAs(users.procurement);
      await expect(loggedIn.heading).toHaveText('My tasks');
      await expect(loggedIn.row(raised.title)).toBeVisible();
      await expect(loggedIn.row(raised.title)).toContainText('Select supplier →');
    },
  );
});
