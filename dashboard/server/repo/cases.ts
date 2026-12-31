// Test cases, read live from test-cases/**/*.md with the repository's own parser (scripts/case-catalog.mjs),
// so the dashboard can never disagree with the approval hook or `npm run cases:check` about a case's status.
// Nothing here writes to test-cases/.
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error -- plain JS module from the framework, typed by its JSDoc only
import { loadCatalog, idOfTitle } from '../../../scripts/case-catalog.mjs';
import type {
  AutomationState,
  CaseInventory,
  LinkedTest,
  TestCaseDetail,
  TestCaseSummary,
} from '../../shared/types.ts';

interface CatalogEntry {
  id: string;
  title: string;
  status: string | null;
  priority: string | null;
  requirement: string | null;
  automatedIn: string | null;
  line: number;
  file: string;
}

const typedLoadCatalog = loadCatalog as (root: string) => { byId: Map<string, CatalogEntry>; problems: string[] };
export const leadingCaseId = idOfTitle as (title: string) => string | null;

export const CASE_ID = /^[A-Z][A-Z0-9]{1,9}-\d{2,}$/;

const FIELD = /^\s*-\s*\*\*([A-Za-z ]+):\*\*\s*(.*?)\s*$/;
const SECTION = /^\*\*([^*]+?):\*\*\s*(.*)$/;
const HEADING = /^#{1,3}\s/;
const emptyValue = (v: string | undefined) => !v || v === '—' || v === '-';

export interface CaseBlock {
  fields: Record<string, string>;
  startingPoint: string | null;
  steps: string[];
  expected: string[];
  notes: string | null;
}

/** Split one case's lines (after its ### heading, up to the next heading) into fields and sections. */
export function parseCaseBlock(lines: string[]): CaseBlock {
  const fields: Record<string, string> = {};
  const sections = new Map<string, string[]>();
  const notes: string[] = [];
  let section: string | null = null;
  let inFields = true;

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const field = inFields ? line.match(FIELD) : null;
    if (field) {
      fields[field[1].trim()] = field[2];
      continue;
    }
    if (line.trim() === '') {
      if (section) sections.get(section)!.push('');
      continue;
    }
    inFields = false;
    const sec = line.match(SECTION);
    if (sec) {
      section = sec[1].trim().toLowerCase();
      sections.set(section, sec[2] ? [sec[2]] : []);
      continue;
    }
    if (section) sections.get(section)!.push(line);
    else notes.push(line);
  }

  const items = (body: string[] | undefined, start: RegExp): string[] => {
    const out: string[] = [];
    for (const l of body ?? []) {
      if (start.test(l.trim())) out.push(l.trim().replace(start, '').trim());
      else if (l.trim() && out.length) out[out.length - 1] += ` ${l.trim()}`;
      else if (l.trim()) out.push(l.trim());
    }
    return out;
  };
  const text = (body: string[] | undefined) => {
    const t = (body ?? []).join('\n').trim();
    return t || null;
  };

  const known = new Set(['starting point', 'steps', 'expected']);
  for (const [name, body] of sections) {
    if (!known.has(name)) notes.push(`${name[0].toUpperCase()}${name.slice(1)}: ${body.join('\n').trim()}`);
  }

  return {
    fields,
    startingPoint: text(sections.get('starting point')),
    steps: items(sections.get('steps'), /^\d+[.)]\s+/),
    expected: items(sections.get('expected'), /^[-*]\s+/),
    notes: notes.join('\n').trim() || null,
  };
}

function automationState(status: string | null, tests: LinkedTest[] | null): AutomationState {
  if (tests === null) return status === 'Automated' ? 'automated-unverified' : 'not-automated';
  if (status === 'Automated') return tests.length ? 'automated' : 'automated-missing-test';
  return tests.length ? 'has-test-not-marked' : 'not-automated';
}

interface FileInfo {
  featureTitle: string;
  lines: string[];
}

export interface LoadedCases {
  inventory: CaseInventory;
  details: Map<string, Omit<TestCaseDetail, 'fileLastCommit' | 'fileUncommitted' | 'sourceUrl'>>;
}

/**
 * Read every case. `tests` is the Playwright test list, or null when it could not be read
 * (then links are unknown rather than empty, and no discrepancy is reported).
 */
export function loadCases(
  root: string,
  tests: { list: LinkedTest[]; listedAt: string } | null,
  testsError: string | null,
): LoadedCases {
  const { byId, problems } = typedLoadCatalog(root);

  const testsByCase = new Map<string, LinkedTest[]>();
  const orphanTests: LinkedTest[] = [];
  for (const t of tests?.list ?? []) {
    const id = leadingCaseId(t.title);
    if (id && byId.has(id)) testsByCase.set(id, [...(testsByCase.get(id) ?? []), t]);
    else orphanTests.push(t);
  }

  const files = new Map<string, FileInfo>();
  const fileInfo = (rel: string): FileInfo => {
    let info = files.get(rel);
    if (!info) {
      const lines = fs.readFileSync(path.join(root, rel), 'utf8').split(/\r?\n/);
      const h1 = lines.find((l) => /^#\s/.test(l));
      info = { lines, featureTitle: h1 ? h1.replace(/^#\s+/, '').trim() : rel };
      files.set(rel, info);
    }
    return info;
  };

  const details: LoadedCases['details'] = new Map();
  const cases: TestCaseSummary[] = [];
  for (const entry of [...byId.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    const info = fileInfo(entry.file);
    const end = info.lines.findIndex((l, i) => i >= entry.line && HEADING.test(l));
    const block = parseCaseBlock(info.lines.slice(entry.line, end === -1 ? undefined : end));
    const linked = tests ? (testsByCase.get(entry.id) ?? []) : null;
    const summary: TestCaseSummary = {
      id: entry.id,
      title: entry.title,
      status: entry.status,
      priority: entry.priority,
      requirement: entry.requirement,
      feature: entry.file.replace(/^test-cases\//, '').replace(/\.md$/, ''),
      featureTitle: info.featureTitle,
      file: entry.file,
      line: entry.line,
      automatedIn: entry.automatedIn,
      approved: emptyValue(block.fields.Approved) ? null : block.fields.Approved,
      dataImpact: emptyValue(block.fields['Data impact']) ? null : block.fields['Data impact'],
      automationState: automationState(entry.status, linked),
      linkedTests: linked ?? [],
    };
    cases.push(summary);
    details.set(entry.id, { ...summary, ...block });
  }

  return {
    inventory: {
      cases,
      problems,
      testsListedAt: tests?.listedAt ?? null,
      testsError,
      orphanTests,
      loadedAt: new Date().toISOString(),
    },
    details,
  };
}
