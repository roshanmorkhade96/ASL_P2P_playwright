import type { Locator, Page } from '@playwright/test';
import type { RequisitionRecipe } from '@data/requisitions';

/**
 * The requisition form dialog: "New purchase requisition" (workspace) or "Edit PR-2026-nnnn" (record page).
 * The comboboxes (type, entity, category, cost centre) are custom widgets: click, then pick the option by name.
 */
export class RequisitionFormComponent {
  readonly dialog: Locator;
  readonly requirement: Locator;
  readonly typeCombobox: Locator;
  readonly entityCombobox: Locator;
  readonly categoryCombobox: Locator;
  readonly costCentreCombobox: Locator;
  /** "Required by" (shows "Already received" and is not used for a retrospective request). */
  readonly requiredBy: Locator;
  readonly businessReason: Locator;
  /** Only for the type "Retrospective (already purchased)". */
  readonly attachInvoiceButton: Locator;
  readonly addItemButton: Locator;
  readonly saveDraftButton: Locator;
  readonly submitButton: Locator;
  /** Edit dialog only. */
  readonly saveChangesButton: Locator;
  readonly saveAndResubmitButton: Locator;
  readonly closeButton: Locator;

  constructor(
    private readonly page: Page,
    dialogName: string | RegExp,
  ) {
    this.dialog = page.getByRole('dialog', { name: dialogName });
    this.requirement = this.dialog.getByRole('textbox', { name: 'Requirement' });
    this.typeCombobox = this.dialog.getByRole('combobox', { name: 'Requisition type' });
    this.entityCombobox = this.dialog.getByRole('combobox', { name: 'Entity' });
    this.categoryCombobox = this.dialog.getByRole('combobox', { name: 'Purchase category' });
    this.costCentreCombobox = this.dialog.getByRole('combobox', { name: 'Cost centre' });
    this.requiredBy = this.dialog.getByRole('textbox', { name: 'DD-MM-YYYY' });
    this.businessReason = this.dialog.getByRole('textbox', { name: /^Business reason/ });
    this.attachInvoiceButton = this.dialog.getByRole('button', { name: 'Attach invoice' });
    this.addItemButton = this.dialog.getByRole('button', { name: 'Add item' });
    this.saveDraftButton = this.dialog.getByRole('button', { name: 'Save draft' });
    this.submitButton = this.dialog.getByRole('button', { name: 'Submit request' });
    this.saveChangesButton = this.dialog.getByRole('button', { name: 'Save changes' });
    this.saveAndResubmitButton = this.dialog.getByRole('button', { name: 'Save and resubmit' });
    this.closeButton = this.dialog.getByRole('button', { name: 'Close' });
  }

  /** The nth item line (0-based): a row of the items table that has a catalogue item box (skips the header row). */
  lineRow(index: number): Locator {
    return this.dialog
      .getByRole('row')
      .filter({ has: this.page.getByRole('combobox', { name: 'Catalogue item' }) })
      .nth(index);
  }

  lineItem(index: number): Locator {
    return this.lineRow(index).getByRole('combobox', { name: 'Catalogue item' });
  }

  /** The quantity box has no accessible name (only a column header), so it is the row's only spinbutton. */
  lineQty(index: number): Locator {
    return this.lineRow(index).getByRole('spinbutton');
  }

  /** Opens a custom combobox and picks the option with exactly this name (e.g. "IT" is also inside other names). */
  async choose(combobox: Locator, option: string): Promise<void> {
    await combobox.click();
    await this.page.getByRole('option', { name: option, exact: true }).click();
  }

  /**
   * Types the item's name and clicks the matching suggestion. (Pressing Enter picks whatever suggestion is first
   * at that moment, which can still be the previous filter's result.)
   */
  async pickItem(index: number, item: string): Promise<void> {
    await this.lineItem(index).fill(item);
    await this.page.getByRole('option', { name: item, exact: true }).click();
  }

  async setQty(index: number, qty: number | string): Promise<void> {
    await this.lineQty(index).fill(String(qty));
  }

  /**
   * Fills the whole form from a recipe. Order matters: type, entity and category first (they reset the cost
   * centre and the item list), then the date, then the lines. The cost centre is never touched (the last item picked
   * sets it).
   */
  async fill(recipe: RequisitionRecipe, title: string, requiredByDate: string): Promise<void> {
    await this.requirement.fill(title);
    if (recipe.type) await this.choose(this.typeCombobox, recipe.type);
    // Category first: the cost centre follows the entity chosen last (choosing a category after the entity
    // resets it to the Irish cost centre, e.g. DUB-ADM instead of EMA-ADM).
    if (recipe.category) await this.choose(this.categoryCombobox, recipe.category);
    if (recipe.entity) await this.choose(this.entityCombobox, recipe.entity);
    if (!recipe.type) await this.requiredBy.fill(requiredByDate);
    if (recipe.businessReason) await this.businessReason.fill(recipe.businessReason);
    for (const [index, line] of recipe.lines.entries()) {
      if (index > 0) await this.addItemButton.click();
      await this.pickItem(index, line.item);
      await this.setQty(index, line.qty);
    }
    // Picking an item can move the cost centre by itself; a recipe that names one sets it last.
    if (recipe.costCentre) await this.choose(this.costCentreCombobox, recipe.costCentre);
    if (recipe.attachInvoice) await this.attachInvoiceButton.click();
  }

  async saveDraft(): Promise<void> {
    await this.saveDraftButton.click();
  }

  async submit(): Promise<void> {
    await this.submitButton.click();
  }

  async saveAndResubmit(): Promise<void> {
    await this.saveAndResubmitButton.click();
  }
}
