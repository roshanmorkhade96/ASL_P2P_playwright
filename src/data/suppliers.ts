/** Supplier organisations on the shared demo data. */
export const suppliers = {
  cloudDock: 'CloudDock Aviation IT',
  aerLynx: 'AerLynx Cargo Systems',
  atlantic: 'Atlantic Crew Mobility',
  northlight: 'Northlight Communications',
} as const;

/** The 11 suppliers Procurement is offered in "Select supplier" (release 0.1.3). */
export const offeredSuppliers = [
  'AerLynx Cargo Systems',
  'Atlantic Crew Mobility',
  'BrightPath Training',
  'Brussels RampWorks',
  'CloudDock Aviation IT',
  'Harbour Office Supplies',
  'Lumière Aviation Services',
  'Manche Engine Analytics',
  'Meridian Advisory Partners',
  'Northbank Aero Parts',
  'Northlight Communications',
] as const;

/** Suppliers with incomplete onboarding / bank verification: never offered. */
export const notOfferedSuppliers = ['SkyBridge ULD Services', 'Canal ColdChain'] as const;
