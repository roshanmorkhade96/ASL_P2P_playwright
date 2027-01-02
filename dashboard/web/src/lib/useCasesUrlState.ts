// Sync the Review cases filter/sort state with the URL hash. Reads the current params on mount; writes changes
// back as the user edits. Uses history.replaceState so the filter state doesn't clutter the browser's back stack.
// The dashboard's hash router stays the source of truth for `id` and `tab`.
import { useEffect, useState } from 'react';
import { EMPTY_FILTER, type CasesFilter, type Preset } from '../components/CasesToolbar';
import { parseHash } from './router';
import type { SortOrder } from './casesFilter';

const FILTER_KEYS = ['q', 'area', 'status', 'priority', 'criticality', 'preset', 'group', 'hide', 'sort'] as const;

export function readFromHash(): { filter: CasesFilter; sort: SortOrder } {
  const { params } = parseHash(window.location.hash);
  const toSet = (v: string | null): Set<string> => new Set(v ? v.split(',').filter(Boolean) : []);
  const preset = params.get('preset') as Preset;
  const sortRaw = params.get('sort') ?? 'id:asc';
  const [col, dir] = sortRaw.split(':');
  return {
    filter: {
      ...EMPTY_FILTER,
      search: params.get('q') ?? '',
      area: toSet(params.get('area')),
      status: toSet(params.get('status')),
      priority: toSet(params.get('priority')),
      criticality: toSet(params.get('criticality')),
      preset:
        preset === 'ready' || preset === 'needs_rereview' || preset === 'mine' || preset === 'changed' ? preset : null,
      groupByArea: params.get('group') === '1',
      hiddenColumns: toSet(params.get('hide')),
    },
    sort: { col: (col as SortOrder['col']) || 'id', dir: dir === 'desc' ? 'desc' : 'asc' },
  };
}

function writeToHash(filter: CasesFilter, sort: SortOrder) {
  const hash = window.location.hash;
  const [base, query = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  // Remove all filter keys first, then set the ones with a value.
  for (const k of FILTER_KEYS) params.delete(k);
  if (filter.search) params.set('q', filter.search);
  if (filter.area.size) params.set('area', [...filter.area].join(','));
  if (filter.status.size) params.set('status', [...filter.status].join(','));
  if (filter.priority.size) params.set('priority', [...filter.priority].join(','));
  if (filter.criticality.size) params.set('criticality', [...filter.criticality].join(','));
  if (filter.preset) params.set('preset', filter.preset);
  if (filter.groupByArea) params.set('group', '1');
  if (filter.hiddenColumns.size) params.set('hide', [...filter.hiddenColumns].join(','));
  if (!(sort.col === 'id' && sort.dir === 'asc')) params.set('sort', `${sort.col}:${sort.dir}`);
  const q = params.toString();
  const next = `#${base}${q ? `?${q}` : ''}`;
  if (next !== hash) history.replaceState(null, '', next);
}

export function useCasesUrlState(): {
  filter: CasesFilter;
  setFilter: (f: CasesFilter) => void;
  sort: SortOrder;
  setSort: (s: SortOrder) => void;
} {
  const [filter, setFilter] = useState<CasesFilter>(() => readFromHash().filter);
  const [sort, setSort] = useState<SortOrder>(() => readFromHash().sort);
  useEffect(() => {
    writeToHash(filter, sort);
  }, [filter, sort]);
  return { filter, setFilter, sort, setSort };
}
