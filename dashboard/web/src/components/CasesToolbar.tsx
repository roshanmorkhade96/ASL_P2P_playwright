// Toolbar for Review cases: search, multi-select chip filters (Area / Status / Priority / Criticality), quick
// presets, view mode (flat vs grouped by area) and a column-visibility menu. State flows back up via onChange so
// the parent CasesPanel owns the canonical filter state and can sync it to the URL.
import { Check, Columns3, Eye, EyeOff, Filter, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CaseReview } from '@shared/types';
import { cn } from '../lib/utils';
import { Badge, Button } from './ui/primitives';

export type Preset = 'ready' | 'needs_rereview' | 'mine' | 'changed' | null;

export interface CasesFilter {
  search: string;
  area: Set<string>;
  status: Set<string>;
  priority: Set<string>;
  criticality: Set<string>;
  preset: Preset;
  groupByArea: boolean;
  hiddenColumns: Set<string>;
}

export const EMPTY_FILTER: CasesFilter = {
  search: '',
  area: new Set(),
  status: new Set(),
  priority: new Set(),
  criticality: new Set(),
  preset: null,
  groupByArea: false,
  hiddenColumns: new Set(),
};

export const PRESET_LABEL: Record<NonNullable<Preset>, string> = {
  ready: 'Ready to approve',
  needs_rereview: 'Needs re-review',
  mine: 'My last decision',
  changed: 'Changed after approval',
};

export const COLUMN_LABELS: { key: string; label: string; alwaysVisible?: boolean }[] = [
  { key: 'select', label: 'Select', alwaysVisible: true },
  { key: 'id', label: 'ID', alwaysVisible: true },
  { key: 'title', label: 'Title', alwaysVisible: true },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'criticality', label: 'Criticality' },
  { key: 'version', label: 'Version' },
  { key: 'lastDecision', label: 'Last decision' },
];

/** Derive distinct values for each chip group from the current case set, so only real options appear. */
export function deriveFacets(cases: CaseReview[]): {
  area: string[];
  status: string[];
  priority: string[];
  criticality: string[];
} {
  const area = new Set<string>();
  const status = new Set<string>();
  const priority = new Set<string>();
  const criticality = new Set<string>();
  for (const c of cases) {
    const m = /^([A-Z]+)/.exec(c.id);
    if (m) area.add(m[1]);
    if (c.status) status.add(c.status);
    if (c.priority) priority.add(c.priority);
    if (c.criticality) criticality.add(c.criticality);
  }
  const sortBy = <T extends string>(set: Set<T>, order?: T[]) =>
    order ? [...set].sort((a, b) => order.indexOf(a) - order.indexOf(b)) : [...set].sort();
  return {
    area: sortBy(area),
    status: sortBy(status, ['Draft', 'Needs-update', 'Approved', 'Deprecated']),
    priority: sortBy(priority, ['Critical', 'High', 'Medium', 'Low']),
    criticality: sortBy(criticality, ['Critical', 'Normal']),
  };
}

function ChipGroup({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: string[];
  selected: Set<string>;
  onToggle: (v: string) => void;
}) {
  if (!options.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-xs font-medium text-ink-2">{label}</span>
      {options.map((o) => {
        const on = selected.has(o);
        return (
          <button
            key={o}
            type="button"
            onClick={() => onToggle(o)}
            aria-pressed={on}
            className={cn(
              'cursor-pointer rounded-full border px-2 py-0.5 text-xs transition-colors',
              on
                ? 'border-accent bg-accent-tint text-accent-strong'
                : 'border-border bg-surface text-ink-2 hover:bg-surface-2',
            )}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

function Popover({
  open,
  onClose,
  children,
  align = 'right',
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  align?: 'left' | 'right';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', on));
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', on);
      document.removeEventListener('keydown', esc);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      className={cn(
        'absolute top-full z-30 mt-1 min-w-48 rounded-md border border-border bg-surface p-2 shadow-lg',
        align === 'right' ? 'right-0' : 'left-0',
      )}
    >
      {children}
    </div>
  );
}

export function CasesToolbar({
  filter,
  facets,
  totalCount,
  visibleCount,
  selectedCount,
  searchRef,
  onChange,
  onClear,
}: {
  filter: CasesFilter;
  facets: ReturnType<typeof deriveFacets>;
  totalCount: number;
  visibleCount: number;
  selectedCount: number;
  searchRef?: React.RefObject<HTMLInputElement | null>;
  onChange: (next: CasesFilter) => void;
  onClear: () => void;
}) {
  const [presetOpen, setPresetOpen] = useState(false);
  const [colOpen, setColOpen] = useState(false);
  const toggle = <K extends 'area' | 'status' | 'priority' | 'criticality'>(key: K, v: string) => {
    const next = new Set(filter[key]);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange({ ...filter, [key]: next, preset: null });
  };
  const toggleColumn = (key: string) => {
    const next = new Set(filter.hiddenColumns);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange({ ...filter, hiddenColumns: next });
  };
  const anyActive =
    filter.search ||
    filter.area.size ||
    filter.status.size ||
    filter.priority.size ||
    filter.criticality.size ||
    filter.preset;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            ref={searchRef}
            type="search"
            aria-label="Search cases"
            placeholder="Search ID or title …   ( / )"
            value={filter.search}
            onChange={(e) => onChange({ ...filter, search: e.target.value, preset: null })}
            className="h-10 w-full rounded-lg border border-border bg-surface pr-3 pl-8 text-sm text-ink placeholder:text-ink-3"
          />
        </div>
        <div className="relative">
          <Button size="sm" variant="ghost" onClick={() => setPresetOpen((v) => !v)}>
            <Filter className="h-4 w-4" aria-hidden /> Preset
            {filter.preset && (
              <Badge tone="accent" className="ml-1">
                {PRESET_LABEL[filter.preset]}
              </Badge>
            )}
          </Button>
          <Popover open={presetOpen} onClose={() => setPresetOpen(false)} align="left">
            <ul className="space-y-0.5 text-sm">
              {(Object.keys(PRESET_LABEL) as NonNullable<Preset>[]).map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({
                        ...EMPTY_FILTER,
                        groupByArea: filter.groupByArea,
                        hiddenColumns: filter.hiddenColumns,
                        preset: p,
                      });
                      setPresetOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left hover:bg-surface-2"
                  >
                    {filter.preset === p ? (
                      <Check className="h-3.5 w-3.5 text-accent" aria-hidden />
                    ) : (
                      <span className="w-3.5" />
                    )}
                    {PRESET_LABEL[p]}
                  </button>
                </li>
              ))}
            </ul>
          </Popover>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-ink-2">
          <input
            type="checkbox"
            checked={filter.groupByArea}
            onChange={(e) => onChange({ ...filter, groupByArea: e.target.checked })}
          />
          Group by area
        </label>
        <div className="relative">
          <Button size="sm" variant="ghost" onClick={() => setColOpen((v) => !v)}>
            <Columns3 className="h-4 w-4" aria-hidden /> Columns
          </Button>
          <Popover open={colOpen} onClose={() => setColOpen(false)}>
            <ul className="space-y-0.5 text-sm">
              {COLUMN_LABELS.filter((c) => !c.alwaysVisible).map((c) => {
                const on = !filter.hiddenColumns.has(c.key);
                return (
                  <li key={c.key}>
                    <button
                      type="button"
                      onClick={() => toggleColumn(c.key)}
                      className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left hover:bg-surface-2"
                    >
                      {on ? (
                        <Eye className="h-3.5 w-3.5 text-accent" aria-hidden />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-ink-3" aria-hidden />
                      )}
                      {c.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Popover>
        </div>
        {anyActive && (
          <Button size="sm" variant="ghost" onClick={onClear} aria-label="Clear all filters">
            <X className="h-4 w-4" aria-hidden /> Clear
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
        <span>
          Showing <strong className="text-ink">{visibleCount}</strong> of {totalCount} case
          {totalCount === 1 ? '' : 's'}
          {selectedCount > 0 && <span className="ml-1">· {selectedCount} selected</span>}
        </span>
        <ChipGroup label="Area" options={facets.area} selected={filter.area} onToggle={(v) => toggle('area', v)} />
        <ChipGroup
          label="Status"
          options={facets.status}
          selected={filter.status}
          onToggle={(v) => toggle('status', v)}
        />
        <ChipGroup
          label="Priority"
          options={facets.priority}
          selected={filter.priority}
          onToggle={(v) => toggle('priority', v)}
        />
        <ChipGroup
          label="Criticality"
          options={facets.criticality}
          selected={filter.criticality}
          onToggle={(v) => toggle('criticality', v)}
        />
      </div>
    </div>
  );
}
