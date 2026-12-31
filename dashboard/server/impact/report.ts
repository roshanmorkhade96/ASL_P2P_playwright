// Builds an ImpactReport for one source of changes: the working tree, this branch since it left the default
// branch, or one commit. Read-only: git diff/show/log and the files on disk.
import fs from 'node:fs';
import path from 'node:path';
import type { ImpactReport, ImpactSource, LinkedTest, TestCaseSummary } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import {
  branchDiff,
  classifyPath,
  fileAt,
  commitDiff,
  commitInfo,
  defaultBase,
  rangeDiff,
  resolveCommit,
  untrackedFiles,
  workingDiff,
  type DiffFile,
} from '../repo/changes.ts';
import { caseFileSources, latestByCase, requirementDocs } from '../trace/sources.ts';
import { analyzeImpact } from './analyze.ts';
import { buildGraph } from './graph.ts';

/** Areas whose changed lines are traced (their text is read). */
const TRACED = new Set([
  'spec',
  'fixture',
  'page-object',
  'component',
  'flow',
  'data',
  'util',
  'test-case',
  'requirement',
]);

export interface ImpactDeps {
  root: string;
  db: Db;
  remoteUrl: string | null;
  casesAndTests: () => Promise<{ cases: TestCaseSummary[]; tests: LinkedTest[] | null; testsError: string | null }>;
}

export async function impactReport(
  deps: ImpactDeps,
  source: ImpactSource,
  sha?: string,
  to?: string,
): Promise<ImpactReport> {
  const { root } = deps;
  let files: DiffFile[];
  let label: string;
  let base: string | null = null;
  let commit: ImpactReport['commit'] = null;
  let rev: string | null = null; // where the changed files are read: null = the disk

  if (source === 'working') {
    files = await workingDiff(root, await untrackedFiles(root));
    label = 'Uncommitted changes';
    base = 'HEAD';
  } else if (source === 'branch') {
    base = await defaultBase(root);
    if (!base) throw new HttpError(404, 'No default branch (origin/HEAD, origin/main or main) to compare with.');
    files = await branchDiff(root, base);
    rev = 'HEAD';
    label = `Committed on this branch since it left ${base}`;
  } else if (source === 'range') {
    // Between two commits (e.g. the commits of two builds): sha = from, to = to.
    const from = sha ? await resolveCommit(root, sha) : null;
    const until = to ? await resolveCommit(root, to) : null;
    if (!from || !until) throw new HttpError(404, 'Both commits must exist in this repository.');
    files = await rangeDiff(root, from, until);
    rev = until;
    base = from.slice(0, 7);
    label = `Changes from ${from.slice(0, 7)} to ${until.slice(0, 7)}`;
  } else {
    const full = sha ? await resolveCommit(root, sha) : null;
    if (!full) throw new HttpError(404, 'Commit not found in this repository.');
    files = await commitDiff(root, full);
    rev = full;
    commit = await commitInfo(root, full, deps.remoteUrl);
    label = `Commit ${full.slice(0, 7)}`;
    base = commit?.merge ? 'its first parent' : 'its parent';
  }

  // Each changed file in the version its diff describes, so changed line numbers land on the right lines.
  const texts = new Map<string, string[] | null>();
  for (const f of files) {
    if (f.kind === 'deleted' || (!TRACED.has(classifyPath(f.path)) && f.path !== 'package.json')) continue;
    let text: string | null = null;
    if (rev) text = await fileAt(root, rev, f.path);
    else
      try {
        text = fs.readFileSync(path.join(root, f.path), 'utf8');
      } catch {
        text = null;
      }
    texts.set(f.path, text === null ? null : text.split(/\r?\n/));
  }

  const { cases, tests, testsError } = await deps.casesAndTests();
  const caseFiles = [...new Set(cases.map((c) => c.file))];
  const result = analyzeImpact({
    files,
    graph: buildGraph(root),
    tests,
    cases,
    readLines: (file) => texts.get(file) ?? null,
    sources: caseFileSources(root, caseFiles),
    docs: requirementDocs(root),
    latest: latestByCase(deps.db),
  });

  const limits = [
    source === 'working'
      ? 'Dependencies are read from the files as they are now.'
      : 'Dependencies are read from the files as they are now, not as they were when the change was made.',
    'A test is linked to a changed method or locator by its name: a member with the same name on another page object matches too. Tests that only reach the file are listed at the weaker "uses changed file" level.',
    'Effects outside the code (the shared demo data, a new app release) do not show up here.',
    ...result.notes,
  ];
  if (testsError)
    limits.unshift(`The test list could not be read (${testsError}): only case and requirement changes are traced.`);

  return {
    source,
    label,
    base,
    commit,
    generatedAt: new Date().toISOString(),
    files: result.files,
    tests: result.tests,
    cases: result.cases,
    limits,
    testsError,
  };
}
