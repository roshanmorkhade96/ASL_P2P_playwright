import type { Locator } from '@playwright/test';

/**
 * One "label / value" pair of a detail list (e.g. "Current owner" -> "Procurement", or the budget panel's
 * "This requisition"). The app renders each `<dt>`/`<dd>` pair inside its own plain `<div>`; the innermost
 * div that contains the term is the pair. Assert with `toContainText` on the returned locator.
 *
 * The tag-based `div` filter is used because the app has no role or label for the pair:
 * switch to data-testid when available.
 */
export function detailRow(scope: Locator, label: string): Locator {
  // A `<dt>` gets no accessible name from its text, so match the term by its exact text.
  const exactLabel = new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
  const term = scope.page().getByRole('term').filter({ hasText: exactLabel });
  // Approved exception (Gate 2, 2026-12-15): no role or label for the pair in the app.
  // oxlint-disable-next-line pom/no-css-or-xpath-locator
  return scope.locator('div').filter({ has: term }).last();
}
