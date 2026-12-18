// Traceability: requirement (and section) -> case -> test -> latest recorded result -> last change -> pull request.
// Every link comes from something written down: the case's Requirement field, its case file's header, the case ID
// at the start of a test title, the run history, git history and GitHub's merge messages. Nothing is guessed.
import type {
  JiraIssueInfo,
  LinkedTest,
  RequirementInfo,
  RequirementSection,
  TestCaseSummary,
  Traceability,
  TraceRow,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { lastCommitPerFile, repoState } from '../repo/git.ts';
import { mergingPullRequest } from '../repo/changes.ts';
import { caseFileSources, latestByCase, requirementDocs } from './sources.ts';

export interface TraceDeps {
  root: string;
  db: Db;
  cases: TestCaseSummary[];
  testsListed: boolean;
  testsError: string | null;
  orphanTests: LinkedTest[];
  jiraProject: string | null;
  jiraIssues: Map<string, JiraIssueInfo>;
  jiraConnected: boolean;
}

/** PR that merged a commit, per (HEAD, commit): stable until HEAD moves. */
const prCache = new Map<string, number | null>();

export async function traceability(deps: TraceDeps): Promise<Traceability> {
  const { root, db, cases } = deps;
  const repo = await repoState(root);
  const sources = caseFileSources(root, [...new Set(cases.map((c) => c.file))]);
  const docs = requirementDocs(root);
  const latest = latestByCase(db);
  const lastCommits = repo.available
    ? await lastCommitPerFile(root, 'tests', repo.remoteUrl).catch(() => new Map<string, never>())
    : new Map();

  const prOf = async (sha: string) => {
    const key = `${repo.headSha}:${sha}`;
    if (!prCache.has(key)) prCache.set(key, await mergingPullRequest(root, sha).catch(() => null));
    return prCache.get(key) ?? null;
  };

  const rows: TraceRow[] = [];
  for (const c of cases) {
    const src = sources.get(c.file);
    const specFiles = [...new Set(c.linkedTests.map((t) => t.file))];
    let lastChange: TraceRow['lastChange'] = null;
    for (const f of specFiles) {
      const commit = lastCommits.get(f);
      if (commit && (!lastChange || commit.date > lastChange.date))
        lastChange = { ...commit, file: f, pullRequest: null };
    }
    if (lastChange) lastChange.pullRequest = await prOf(lastChange.sha);
    rows.push({
      requirement: c.requirement,
      section: src && src.requirement === c.requirement ? src.section : null,
      feature: c.feature,
      featureTitle: c.featureTitle,
      caseId: c.id,
      caseTitle: c.title,
      status: c.status,
      priority: c.priority,
      caseFile: c.file,
      caseLine: c.line,
      approved: c.approved,
      tests: c.linkedTests.map((t) => ({ title: t.title, file: t.file, line: t.line })),
      latest: latest.get(c.id) ?? [],
      lastChange,
      specUncommitted: specFiles.some((f) => repo.dirty.includes(f)),
    });
  }

  const eligible = (r: TraceRow) => r.status === 'Approved' || r.status === 'Automated';
  const failing = (r: TraceRow) => r.latest.some((l) => l.status === 'failed' || l.status === 'broken');
  const passing = (r: TraceRow) => r.latest.length > 0 && r.latest.every((l) => l.status === 'passed');
  const count = (list: TraceRow[]) => ({
    cases: list.length,
    eligible: list.filter(eligible).length,
    automated: list.filter((r) => r.status === 'Automated').length,
    passing: list.filter(passing).length,
    failing: list.filter(failing).length,
  });

  const byReq = new Map<string, TraceRow[]>();
  for (const r of rows) {
    const key = r.requirement ?? '(none)';
    byReq.set(key, [...(byReq.get(key) ?? []), r]);
  }
  const project = deps.jiraProject;
  const requirements: RequirementInfo[] = [...byReq.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, list]) => {
      // The document the case files cite for this requirement (several files can share an ID prefix, e.g. a test
      // pack and its open questions); only when none is cited, the first file named after the ID.
      const cited = [...sources.values()].find((s) => s.requirement === id && s.doc)?.doc;
      const doc = docs.find((d) => d.file === cited) ?? docs.find((d) => d.id === id) ?? null;
      const isJira = !!project && new RegExp(`^${project}-\\d+$`).test(id);
      const issue = isJira ? deps.jiraIssues.get(id) : undefined;
      const sectionNames = [...new Set(list.map((r) => r.section ?? '(no section named)'))];
      const sections: RequirementSection[] = sectionNames.map((name) => {
        const inSection = list.filter((r) => (r.section ?? '(no section named)') === name);
        return {
          name,
          line: doc?.sections.find((s) => s.name === name)?.start ?? null,
          caseFiles: [...new Set(inSection.map((r) => r.caseFile))],
          ...count(inSection),
        };
      });
      const c = count(list);
      return {
        id,
        kind: doc ? 'document' : isJira ? 'jira' : 'unknown',
        doc: doc?.file ?? null,
        title: doc?.title ?? issue?.summary ?? null,
        jira: issue ? { status: issue.status, summary: issue.summary, url: issue.url } : null,
        sections: sections.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity) || a.name.localeCompare(b.name)),
        ...c,
        notRun: list.filter((r) => eligible(r) && r.tests.length > 0 && r.latest.length === 0).length,
      };
    });

  const latestRun = db.prepare('SELECT MAX(COALESCE(started_at, ingested_at)) AS at FROM test_run').get() as {
    at: string | null;
  };

  return {
    generatedAt: new Date().toISOString(),
    latestRunAt: latestRun.at,
    requirements,
    rows,
    gaps: {
      approvedWithoutTest: deps.testsListed
        ? rows.filter((r) => r.status === 'Approved' && r.tests.length === 0).map((r) => r.caseId)
        : [],
      automatedNeverRun: rows
        .filter((r) => r.status === 'Automated' && r.tests.length > 0 && r.latest.length === 0)
        .map((r) => r.caseId),
      failingLatest: rows.filter(failing).map((r) => r.caseId),
      testsWithoutCase: deps.orphanTests.filter((t) => t.file !== 'tests/seed.spec.ts'),
    },
    defectsNote: deps.jiraConnected
      ? 'Defects are listed below (Defects): those linked from failures or cases and those recorded with manual results, with their Jira status from the last Refresh.'
      : 'Defects are listed below (Defects): those linked from failures or cases and those recorded with manual results. Jira is not connected, so their Jira status is not shown.',
    testsError: deps.testsError,
  };
}
