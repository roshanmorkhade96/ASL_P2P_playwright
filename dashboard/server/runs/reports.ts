// The report files the framework writes, whether they exist, and which recorded run (if any) wrote them.
import fs from 'node:fs';
import path from 'node:path';
import type { ReportFile, RunSummary } from '../../shared/types.ts';

interface Def {
  kind: ReportFile['kind'];
  name: string;
  location: string;
  url: string | null;
  /** Written by `playwright test` itself (so its time places it in a run), or generated afterwards. */
  writtenByRun: boolean;
}

export const REPORT_DEFS: Def[] = [
  {
    kind: 'playwright-html',
    name: 'Playwright HTML report',
    location: 'playwright-report/index.html',
    url: '/reports/playwright/index.html',
    writtenByRun: true,
  },
  { kind: 'junit', name: 'JUnit XML', location: 'reports/junit.xml', url: null, writtenByRun: true },
  {
    kind: 'traceability',
    name: 'Traceability (requirement → case → test → result)',
    location: 'reports/traceability.md',
    url: null,
    writtenByRun: true,
  },
  {
    kind: 'jira-results',
    name: 'Jira results (read by jira-sync)',
    location: 'reports/jira-results.json',
    url: null,
    writtenByRun: true,
  },
  { kind: 'allure-results', name: 'Allure results (raw)', location: 'allure-results', url: null, writtenByRun: true },
  {
    kind: 'allure-report',
    name: 'Allure report',
    location: 'allure-report/index.html',
    url: null,
    writtenByRun: false,
  },
  {
    kind: 'allure-single',
    name: 'Allure report (single file)',
    location: 'allure-report-single/index.html',
    url: '/reports/allure/index.html',
    writtenByRun: false,
  },
];

/** Totals from a Playwright JUnit file's <testsuites> element. */
export function junitSummary(xml: string): Record<string, number> | null {
  const m = xml.match(/<testsuites\b([^>]*)>/);
  if (!m) return null;
  const attr = (k: string) => Number(m[1].match(new RegExp(`\\b${k}="([\\d.]+)"`))?.[1] ?? NaN);
  const out: Record<string, number> = {};
  for (const k of ['tests', 'failures', 'skipped', 'errors', 'time']) if (!Number.isNaN(attr(k))) out[k] = attr(k);
  return out;
}

function newestIn(dir: string): { mtimeMs: number; files: number; size: number } {
  let mtimeMs = 0;
  let files = 0;
  let size = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('-result.json')) continue;
    const st = fs.statSync(path.join(dir, name));
    mtimeMs = Math.max(mtimeMs, st.mtimeMs);
    files++;
    size += st.size;
  }
  return { mtimeMs, files, size };
}

/** `runs` newest first. A file belongs to a run when it was modified between its start and 10 minutes after it ended. */
export function reportFiles(root: string, runs: RunSummary[]): ReportFile[] {
  const latest = runs[0] ?? null;
  return REPORT_DEFS.map((d) => {
    const full = path.join(root, d.location);
    let modified: number | null = null;
    let size: number | null = null;
    let summary: ReportFile['summary'] = null;
    try {
      if (d.kind === 'allure-results') {
        const st = newestIn(full);
        if (st.files) {
          modified = st.mtimeMs;
          size = st.size;
        }
        summary = { resultFiles: st.files };
      } else {
        const st = fs.statSync(full);
        modified = st.mtimeMs;
        size = st.size;
        if (d.kind === 'junit') summary = junitSummary(fs.readFileSync(full, 'utf8').slice(0, 4000));
      }
    } catch {
      modified = null;
    }
    const at = modified !== null ? new Date(modified).toISOString() : null;
    const run =
      modified !== null && d.writtenByRun
        ? (runs.find(
            (r) =>
              r.startedAt &&
              r.endedAt &&
              modified! >= Date.parse(r.startedAt) - 60_000 &&
              modified! <= Date.parse(r.endedAt) + 10 * 60_000,
          ) ?? null)
        : null;

    let note: string | null = null;
    if (modified === null) note = d.writtenByRun ? 'Not present: written by the next test run.' : 'Not generated.';
    else if (
      d.kind === 'junit' &&
      summary &&
      Number(summary.tests) > 0 &&
      summary.skipped === summary.tests &&
      Number(summary.time) < 1
    )
      note =
        'Every test is skipped and the time is under a second: this file looks like the output of a test listing, not a run.';
    else if (d.writtenByRun && !run)
      note =
        latest?.endedAt && modified > Date.parse(latest.endedAt)
          ? 'Written after the latest recorded run: from a run the dashboard did not see finish, or a listing.'
          : 'Not from a recorded run.';
    else if (!d.writtenByRun) {
      const before = runs.find((r) => r.endedAt && Date.parse(r.endedAt) <= modified!);
      note = `Generated ${at}${before ? `; the latest recorded run before that ended ${before.endedAt}` : ''}.${
        d.kind === 'allure-report' ? ' Open it with npm run allure:open (it needs its own server).' : ''
      }`;
    }
    return {
      kind: d.kind,
      name: d.name,
      location: d.location,
      available: modified !== null,
      modifiedAt: at,
      sizeBytes: size,
      url: modified !== null ? d.url : null,
      runId: run?.runId ?? null,
      note,
      summary,
    };
  });
}
