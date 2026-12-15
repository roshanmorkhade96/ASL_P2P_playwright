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

const macBook = 'MacBook Pro 14" (M4)';

/** Recipes from test-cases/_exploration/2026-12-15-high-priority-flows.md (prices in the "Price table"). */
export const recipes = {
  /** About €3,000 (€2,900.00): tier 1, approved on submission, PO to CloudDock Aviation IT. */
  videoBar: { label: 'tier 1 video bar', lines: [{ item: 'Meeting room video bar', qty: 1 }] },
  /** €39,200.00: waits for the Budget Holder. */
  macBook16: { label: 'macbook 16', lines: [{ item: macBook, qty: 16 }] },
  /** €19,600.00: tier 3, approved on submission. */
  macBook8: { label: 'macbook 8', lines: [{ item: macBook, qty: 8 }] },
  /** Exactly €25,000.00, approved on submission, PO to Northlight Communications. */
  exact25000: {
    label: 'exactly 25000',
    category: 'Marketing & communications',
    lines: [{ item: 'Trade event stand (per event)', qty: 2 }],
  },
  /** Exactly €25,000.01 (needs fractional quantities): waits for the Budget Holder. */
  exact25000_01: {
    label: 'exactly 25000.01',
    category: 'Travel & logistics',
    lines: [
      { item: 'Crew hotel transfer', qty: '431.015' },
      { item: 'Crew shuttle rotation', qty: '0.015' },
      { item: 'Courier shipment — documents', qty: '0.005' },
    ],
  },
  /** £90,086.00 (= €105,400.62): tier 4, waits for the Budget Holder. */
  gbp90000: {
    label: 'GBP 90000',
    entity: entities.uk,
    category: 'Office & consumables',
    costCentre: costCentres.eastMidlandsAdmin,
    lines: [{ item: 'Desk — sit / stand', qty: 155 }],
  },
  /** Retrospective request of €39,200.00: goes straight to Procurement. */
  retrospective39200: {
    label: 'retrospective 39200',
    type: retrospectiveType,
    businessReason: 'Invoice received before approval, QA test',
    attachInvoice: true,
    lines: [{ item: macBook, qty: 16 }],
  },
  /** UK office desk, quantity 1 (£581.20): for the draft cases. */
  ukDesk: {
    label: 'uk desk',
    entity: entities.uk,
    category: 'Office & consumables',
    costCentre: costCentres.eastMidlandsAdmin,
    lines: [{ item: 'Desk — sit / stand', qty: 1 }],
  },
} satisfies Record<string, RequisitionRecipe>;
