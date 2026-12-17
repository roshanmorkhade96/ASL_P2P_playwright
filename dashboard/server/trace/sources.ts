// Inputs shared by change impact and traceability, all read from the repository or the run history:
// - which requirement (and section) each case file says it was written from (its header line),
// - the sections of each local requirement snapshot (requirements/*.md, "## " headings),
// - the latest recorded result of each case in each project.
import fs from 'node:fs';
import path from 'node:path';
import type { LatestCaseResult, ResultStatus } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';

export interface CaseFileSource {
  file: string; // test-cases/...md
  requirement: string | null; // REQ-01, P2P-12, ...
  doc: string | null; // requirements/....md when the header names a file that exists
  section: string | null;
}

/** "Requirement: REQ-01 — requirements/REQ-01-x.md, section "Sign-in, roles and navigation"" (file header). */
export function parseRequirementHeader(line: string): Omit<CaseFileSource, 'file'> | null {
  const m = line.match(/^Requirement:\s*([^\s—-][^\s—]*)\s*(?:[—-]+\s*(.*))?$/);
  if (!m) return null;
  const rest = m[2] ?? '';
  const doc = rest.match(/(requirements\/[^\s,]+\.md)/)?.[1] ?? null;
  const section = rest.match(/section\s+"([^"]+)"/)?.[1] ?? null;
  return { requirement: m[1].replace(/[.,;]$/, ''), doc, section };
}

/** The header of every case file that has one (before its first "## "). */
export function caseFileSources(root: string, caseFiles: string[]): Map<string, CaseFileSource> {
  const out = new Map<string, CaseFileSource>();
  for (const file of caseFiles) {
    let lines: string[];
    try {
      lines = fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/);
    } catch {
      continue;
    }
    for (const line of lines) {
      if (/^##\s/.test(line)) break;
      const parsed = parseRequirementHeader(line.trim());
      if (parsed) {
        const doc = parsed.doc && fs.existsSync(path.join(root, parsed.doc)) ? parsed.doc : null;
        out.set(file, { file, ...parsed, doc });
        break;
      }
    }
  }
  return out;
}

export interface RequirementDoc {
  id: string; // from the file name: REQ-01-x.md -> REQ-01
  file: string;
  title: string | null; // H1
  sections: { name: string; start: number; end: number }[]; // "## " headings, 1-based line spans
}

/** Local requirement snapshots: requirements/<ID>-*.md. */
export function requirementDocs(root: string): RequirementDoc[] {
  const dir = path.join(root, 'requirements');
  if (!fs.existsSync(dir)) return [];
  const docs: RequirementDoc[] = [];
  for (const name of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const id = name.match(/^([A-Z][A-Z0-9]*-\d+)/)?.[1];
    if (!id) continue;
    const lines = fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/);
    const heads = lines.flatMap((l, i) =>
      /^##\s/.test(l) ? [{ name: l.replace(/^##\s+/, '').trim(), line: i + 1 }] : [],
    );
    docs.push({
      id,
      file: `requirements/${name}`,
      title:
        lines
          .find((l) => /^#\s/.test(l))
          ?.replace(/^#\s+/, '')
          .trim() ?? null,
      sections: heads.map((h, i) => ({
        name: h.name,
        start: h.line,
        end: i + 1 < heads.length ? heads[i + 1].line - 1 : lines.length,
      })),
    });
  }
  return docs;
}

const RANK: Record<string, number> = { failed: 5, broken: 4, unknown: 3, passed: 2, skipped: 1 };

/**
 * Latest recorded result of each case per project: the newest run that has that case in that project. When a case
 * has several tests in that run, the worst status wins (failed > broken > passed > skipped).
 */
export function latestByCase(db: Db): Map<string, LatestCaseResult[]> {
  const rows = db
    .prepare(
      `SELECT r.case_id, r.project, r.status, r.run_id, t.started_at,
              (r.status = 'passed' AND EXISTS (SELECT 1 FROM test_attempt a
                 WHERE a.result_id = r.result_id AND a.status IN ('failed','broken'))) AS flaky
         FROM test_result r JOIN test_run t ON t.run_id = r.run_id
        WHERE r.case_id IS NOT NULL
        ORDER BY COALESCE(t.started_at, t.ingested_at) DESC`,
    )
    .all() as {
    case_id: string;
    project: string;
    status: string;
    run_id: string;
    started_at: string | null;
    flaky: number;
  }[];
  const out = new Map<string, LatestCaseResult[]>();
  const chosenRun = new Map<string, string>(); // case|project -> run
  for (const r of rows) {
    const key = `${r.case_id}|${r.project}`;
    const run = chosenRun.get(key);
    if (run && run !== r.run_id) continue; // an older run
    const list = out.get(r.case_id) ?? [];
    const existing = list.find((x) => x.project === r.project);
    if (!existing) {
      chosenRun.set(key, r.run_id);
      list.push({
        project: r.project,
        status: r.status as ResultStatus,
        flaky: !!r.flaky,
        runId: r.run_id,
        startedAt: r.started_at,
      });
      out.set(r.case_id, list);
    } else if ((RANK[r.status] ?? 0) > (RANK[existing.status] ?? 0)) {
      existing.status = r.status as ResultStatus;
      existing.flaky = false;
    } else if (r.flaky && existing.status === 'passed') existing.flaky = true;
  }
  return out;
}
