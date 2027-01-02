// Filter / sort / group helpers for the Review cases table. Pure functions so they can be tested and so the
// CasesPanel only holds state — no derivation logic lives in the component.
import type { CaseReview } from '@shared/types';
import type { CasesFilter, Preset } from '../components/CasesToolbar';

export interface SortOrder {
  col: 'id' | 'title' | 'status' | 'priority' | 'criticality' | 'version' | 'lastDecision';
  dir: 'asc' | 'desc';
}

const PRIORITY_RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const CRITICALITY_RANK: Record<string, number> = { Critical: 0, Normal: 1 };
const STATUS_RANK: Record<string, number> = { Draft: 0, 'Needs-update': 1, Approved: 2, Deprecated: 3 };

export function areaOf(id: string): string {
  const m = /^([A-Z]+)/.exec(id);
  return m ? m[1] : 'OTHER';
}

function presetMatches(c: CaseReview, preset: Preset, myDisplayName: string | null): boolean {
  if (!preset) return true;
  switch (preset) {
    case 'ready':
      return c.status === 'Draft' && !c.changedAfterApproval;
    case 'needs_rereview':
      return c.changedAfterApproval;
    case 'mine':
      return !!myDisplayName && c.lastDecision?.by === myDisplayName;
    case 'changed':
      return c.changedAfterApproval;
  }
}

export function filterCases(cases: CaseReview[], filter: CasesFilter, myDisplayName: string | null): CaseReview[] {
  const q = filter.search.trim().toLowerCase();
  return cases.filter((c) => {
    if (filter.area.size && !filter.area.has(areaOf(c.id))) return false;
    if (filter.status.size && !filter.status.has(c.status ?? '')) return false;
    if (filter.priority.size && !filter.priority.has(c.priority ?? '')) return false;
    if (filter.criticality.size && !filter.criticality.has(c.criticality ?? '')) return false;
    if (q && !c.id.toLowerCase().includes(q) && !c.title.toLowerCase().includes(q)) return false;
    if (!presetMatches(c, filter.preset, myDisplayName)) return false;
    return true;
  });
}

function compare(a: CaseReview, b: CaseReview, col: SortOrder['col']): number {
  switch (col) {
    case 'id':
      return a.id.localeCompare(b.id, undefined, { numeric: true });
    case 'title':
      return a.title.localeCompare(b.title);
    case 'status':
      return (STATUS_RANK[a.status ?? ''] ?? 99) - (STATUS_RANK[b.status ?? ''] ?? 99);
    case 'priority':
      return (PRIORITY_RANK[a.priority ?? ''] ?? 99) - (PRIORITY_RANK[b.priority ?? ''] ?? 99);
    case 'criticality':
      return (CRITICALITY_RANK[a.criticality ?? ''] ?? 99) - (CRITICALITY_RANK[b.criticality ?? ''] ?? 99);
    case 'version':
      return a.version - b.version;
    case 'lastDecision':
      return (a.lastDecision?.at ?? '').localeCompare(b.lastDecision?.at ?? '');
  }
}

export function sortCases(cases: CaseReview[], sort: SortOrder): CaseReview[] {
  const out = cases.slice();
  out.sort((a, b) => (sort.dir === 'desc' ? -1 : 1) * compare(a, b, sort.col));
  return out;
}

export function groupByArea(cases: CaseReview[]): { area: string; cases: CaseReview[] }[] {
  const map = new Map<string, CaseReview[]>();
  for (const c of cases) {
    const a = areaOf(c.id);
    if (!map.has(a)) map.set(a, []);
    map.get(a)!.push(c);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([area, cs]) => ({ area, cases: cs }));
}
