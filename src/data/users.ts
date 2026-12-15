import '../config/env';

/** The roles offered by "Sign in as" on the login page. There are no passwords (yet). */
export type Role = 'Requester' | 'Budget Holder' | 'Procurement' | 'Supplier';

export interface User {
  role: Role;
  /** Only for the Supplier role: the organisation chosen in "Supplier organisation". */
  supplierOrganisation?: string;
}

export const users = {
  requester: { role: 'Requester' },
  budgetHolder: { role: 'Budget Holder' },
  procurement: { role: 'Procurement' },
  supplier: { role: 'Supplier', supplierOrganisation: process.env.SUPPLIER_ORG || 'AerLynx Cargo Systems' },
  supplierAerLynx: { role: 'Supplier', supplierOrganisation: 'AerLynx Cargo Systems' },
  supplierAtlantic: { role: 'Supplier', supplierOrganisation: 'Atlantic Crew Mobility' },
  supplierCloudDock: { role: 'Supplier', supplierOrganisation: 'CloudDock Aviation IT' },
} satisfies Record<string, User>;
