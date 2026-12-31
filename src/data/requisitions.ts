/** One line of a requisition: a catalogue item (typed into "Catalogue item") and a quantity (decimals allowed). */
export interface RequisitionLine {
  item: string;
  qty: number | string;
}

/**
 * What a test types into the "New purchase requisition" form. Anything left out keeps the form's default:
 * entity "ASL Airlines (Ireland) Ltd · ASLI", category "IT", type "New".
 */
export interface RequisitionRecipe {
  /** Short label used in the title: "QA auto HH:MM <label> xxxx". */
  label: string;
  entity?: string;
  category?: string;
  /** "Cost centre" option, set after the lines (the form moves it by itself when an item is picked). */
  costCentre?: string;
  /** "Requisition type" option, e.g. 'Retrospective (already purchased)'. */
  type?: string;
  businessReason?: string;
  /** Click "Attach invoice" (retrospective requests). */
  attachInvoice?: boolean;
  lines: RequisitionLine[];
}

export const entities = {
  ireland: 'ASL Airlines (Ireland) Ltd · ASLI',
  uk: 'ASL Airlines UK Ltd · ASLUK',
} as const;

export const costCentres = {
  eastMidlandsAdmin: 'EMA-ADM — East Midlands administration',
} as const;

export const retrospectiveType = 'Retrospective (already purchased)';
