// Imports test results from GitHub Actions into the run history. Only on request (POST /api/ci/import), never on load.
// For each finished workflow run that GitHub Refresh has listed, it downloads the run's report artifacts (GET only),
// reads allure-results/*-result.json from them in memory, and records one run `gha:<run id>:<attempt>` with the
// branch, commit, event and actor GitHub reported. Evidence files (screenshots, traces) are not copied: the run links
// to the Actions page, where they stay until the artifact expires.
import crypto from 'node:crypto';
import type { CiImportOutcome, CiImportResult, CiImportStatus } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { downloadArtifact, get } from '../external/github.ts';
import { refreshSignatures } from '../failures/store.ts';
import { redact } from '../integrations.ts';
import {
  groupAttempts,
  isPhantom,
  looksLikeListing,
  parseAttempt,
  parseProperties,
  parseRuntime,
  type Attempt,
  type RuntimeInfo,
} from '../runs/allure.ts';
import { writeRun } from '../runs/ingest.ts';
import { readZip } from './zip.ts';

export interface CiImportDeps {
  db: Db;
  env: NodeJS.ProcessEnv;
  fetch: typeof fetch;
  repo: string;
  now?: () => Date;
}

interface GhArtifact {
  id: number;
  name: string;
  size_in_bytes?: number;
  expired?: boolean;
}

/** Artifacts that never hold test results (GitHub Pages bundle). The merged allure-report is used only as a fallback. */
const SKIP = new Set(['github-pages']);
const MERGED = 'allure-report';
const MAX_ARTIFACT_BYTES = 100 * 1024 * 1024;
const RESULT_FILE = /(?:^|\/)allure-results\/[^/]+-result\.json$/;
const ENV_FILE = /(?:^|\/)allure-results\/environment\.properties$/;
const RUNTIME_ZIP_FILE = /(?:^|\/)allure-results\/qa-runtime\.[\w.-]+\.json$/;

export const ciRunId = (id: number, attempt: number | null) => `gha:${id}:${attempt ?? 1}`;

interface CiRow {
  ci_run_id: number;
  name: string | null;
  event: string | null;
  status: string | null;
  conclusion: string | null;
  head_branch: string | null;
  head_sha: string | null;
  run_attempt: number | null;
  actor: string | null;
  url: string | null;
  created_at: string | null;
}

/** Finished runs from the last GitHub Refresh that are not in the run history yet (newest first). */
export function pendingCiRuns(db: Db, limit: number): CiRow[] {
  return db
    .prepare(
      `SELECT * FROM ci_run c WHERE c.status = 'completed'
           AND COALESCE(c.conclusion, '') NOT IN ('cancelled', 'skipped')
           AND NOT EXISTS (SELECT 1 FROM test_run r WHERE r.run_id = 'gha:' || c.ci_run_id || ':' || COALESCE(c.run_attempt, 1))
           AND NOT EXISTS (SELECT 1 FROM ci_import i WHERE i.ci_run_id = c.ci_run_id
                           AND i.run_attempt = COALESCE(c.run_attempt, 1) AND i.outcome <> 'error')
         ORDER BY c.created_at DESC LIMIT ?`,
    )
    .all(limit) as unknown as CiRow[];
}

async function importOne(deps: CiImportDeps, row: CiRow): Promise<CiImportResult> {
  const runId = ciRunId(row.ci_run_id, row.run_attempt);
  const base = { ciRunId: row.ci_run_id, runId, workflow: row.name, url: row.url, createdAt: row.created_at };
  const listed = await get<{ artifacts: GhArtifact[] }>(
    deps,
    `/repos/${deps.repo}/actions/runs/${row.ci_run_id}/artifacts?per_page=100`,
  );
  const usable = listed.artifacts.filter((a) => !SKIP.has(a.name));
  if (!usable.length)
    return { ...base, outcome: 'no-artifacts', results: 0, message: 'The run uploaded no report artifact' };
  const live = usable.filter((a) => !a.expired);
  if (!live.length) return { ...base, outcome: 'expired', results: 0, message: 'Every report artifact has expired' };
  // Per-browser artifacts first; the merged report only when there is nothing else (it repeats the same results).
  const perProject = live.filter((a) => a.name !== MERGED);
  const chosen = perProject.length ? perProject : live;

  const attempts = new Map<string, Attempt>();
  let environment: Record<string, string> | null = null;
  const runtime: RuntimeInfo[] = [];
  const read: string[] = [];
  for (const a of chosen) {
    if ((a.size_in_bytes ?? 0) > MAX_ARTIFACT_BYTES) continue;
    const zip = await downloadArtifact(deps, deps.repo, a.id, MAX_ARTIFACT_BYTES);
    const files = readZip(zip, (n) => RESULT_FILE.test(n) || ENV_FILE.test(n) || RUNTIME_ZIP_FILE.test(n));
    let found = 0;
    for (const [name, content] of files) {
      if (RUNTIME_ZIP_FILE.test(name)) {
        try {
          const r = parseRuntime(JSON.parse(content.toString('utf8')));
          if (r) runtime.push(r);
        } catch {
          // not ours
        }
        continue;
      }
      if (ENV_FILE.test(name)) {
        environment ??= parseProperties(content.toString('utf8'));
        continue;
      }
      try {
        const at = parseAttempt(JSON.parse(content.toString('utf8')));
        if (at && !attempts.has(at.uuid)) {
          attempts.set(at.uuid, at);
          found++;
        }
      } catch {
        // an unreadable result file is skipped, like in local ingestion
      }
    }
    if (found) read.push(a.name);
  }
  const all = [...attempts.values()];
  if (!all.length)
    return { ...base, outcome: 'no-results', results: 0, message: 'No allure-results found in the report artifacts' };
  if (looksLikeListing(all))
    return { ...base, outcome: 'no-results', results: 0, message: 'Only a test listing, not a run' };

  const timed = all.filter((a) => !isPhantom(a));
  const starts = timed.map((a) => a.start).filter((v): v is number => v !== null);
  const stops = timed.map((a) => a.stop).filter((v): v is number => v !== null);
  const results = groupAttempts(all);
  const hash = crypto
    .createHash('sha256')
    .update(
      all
        .map((a) => a.uuid)
        .sort()
        .join('\n'),
    )
    .digest('hex');
  writeRun(deps.db, deps.env, {
    runId,
    source: 'github-actions',
    startedMs: starts.length ? Math.min(...starts) : null,
    endedMs: stops.length ? Math.max(...stops) : null,
    environment: environment?.Environment || null,
    baseUrl: environment?.['Base URL'] || null,
    branch: row.head_branch,
    commit: row.head_sha,
    trigger: 'ci',
    ciRunUrl: row.url,
    interrupted: false,
    note: `GitHub Actions "${row.name ?? 'workflow'}" (${row.event ?? 'event not reported'}), run ${row.ci_run_id} attempt ${
      row.run_attempt ?? 1
    }${row.actor ? ` by ${row.actor}` : ''}; read from ${read.join(', ')}. Screenshots and traces stay in the run's artifacts.`,
    workflowId: null,
    dashboardRunId: null,
    hash,
    results,
    evidence: () => null,
    ingestedAt: (deps.now?.() ?? new Date()).toISOString(),
    runtime,
  });
  return {
    ...base,
    outcome: 'imported',
    results: results.length,
    message: `${results.length} result(s) from ${read.join(', ')}`,
  };
}

/** Imports up to `limit` pending runs, one at a time. A failure on one run is reported and does not stop the others. */
export async function importCiRuns(deps: CiImportDeps, limit = 5): Promise<CiImportResult[]> {
  const out: CiImportResult[] = [];
  for (const row of pendingCiRuns(deps.db, limit)) {
    try {
      out.push(await importOne(deps, row));
    } catch (err) {
      out.push({
        ciRunId: row.ci_run_id,
        runId: ciRunId(row.ci_run_id, row.run_attempt),
        workflow: row.name,
        url: row.url,
        createdAt: row.created_at,
        outcome: 'error' satisfies CiImportOutcome,
        results: 0,
        message: redact((err as Error).message.split('\n')[0].slice(0, 300), deps.env),
      });
    }
  }
  const at = (deps.now?.() ?? new Date()).toISOString();
  const save = deps.db.prepare(
    `INSERT INTO ci_import (ci_run_id, run_attempt, outcome, results, message, run_id, imported_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (ci_run_id, run_attempt) DO UPDATE SET outcome = excluded.outcome, results = excluded.results,
       message = excluded.message, run_id = excluded.run_id, imported_at = excluded.imported_at`,
  );
  for (const r of out)
    save.run(
      r.ciRunId,
      Number(r.runId.split(':')[2]),
      r.outcome,
      r.results,
      r.message,
      r.outcome === 'imported' ? r.runId : null,
      at,
    );
  if (out.some((r) => r.outcome === 'imported')) refreshSignatures(deps.db);
  return out;
}

export function ciImportStatus(
  db: Db,
  configured: { ok: boolean; reason: string | null },
): Omit<CiImportStatus, 'autoSync'> {
  const listedAt = (db.prepare('SELECT MAX(synced_at) AS t FROM ci_run').get() as { t: string | null }).t;
  return {
    configured: configured.ok,
    reason: configured.reason,
    listedAt,
    pending: pendingCiRuns(db, 100_000).length,
    imported: (db.prepare(`SELECT COUNT(*) AS n FROM test_run WHERE source = 'github-actions'`).get() as { n: number })
      .n,
    recent: (
      db
        .prepare(
          `SELECT i.*, c.name, c.url, c.created_at FROM ci_import i LEFT JOIN ci_run c ON c.ci_run_id = i.ci_run_id
           ORDER BY i.imported_at DESC, c.created_at DESC LIMIT 30`,
        )
        .all() as Record<string, unknown>[]
    ).map((r) => ({
      ciRunId: Number(r.ci_run_id),
      runId: typeof r.run_id === 'string' ? r.run_id : ciRunId(Number(r.ci_run_id), Number(r.run_attempt)),
      workflow: typeof r.name === 'string' ? r.name : null,
      url: typeof r.url === 'string' ? r.url : null,
      createdAt: typeof r.created_at === 'string' ? r.created_at : null,
      outcome: String(r.outcome) as CiImportOutcome,
      results: Number(r.results),
      message: typeof r.message === 'string' ? r.message : '',
      importedAt: String(r.imported_at),
    })),
  };
}
