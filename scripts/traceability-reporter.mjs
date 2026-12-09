// Playwright reporter: writes a requirement -> case -> test -> result matrix (one column per browser project)
// after every run, from the plain-English catalog in test-cases/ and the test titles' case IDs.
// Wired in playwright.config.ts; output: reports/traceability.md (git-ignored; uploaded as a CI artifact).
import fs from 'node:fs';
import path from 'node:path';
import { loadCatalog, idOfTitle } from './case-catalog.mjs';

const ICON = { passed: '✅', failed: '❌', flaky: '⚠️', skipped: '⏭️' };

/** One result for a case in one project, from all its tests (a case may map to several tests). */
function combine(outcomes) {
  if (outcomes.includes('failed')) return 'failed';
  if (outcomes.includes('flaky')) return 'flaky';
  if (outcomes.every((o) => o === 'skipped')) return 'skipped';
  return 'passed';
}

const OUTCOME = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };
const cell = (s) => String(s ?? '—').replace(/\|/g, '\\|');

export default class TraceabilityReporter {
  constructor(options = {}) {
    this.outputFile = options.outputFile ?? 'reports/traceability.md';
    /** test.id -> { id, title, file, project, outcome } (latest retry wins) */
    this.tests = new Map();
  }

  onBegin(config) {
    this.root = config.configFile ? path.dirname(config.configFile) : process.cwd();
    this.baseURL = config.projects.find((p) => p.use?.baseURL)?.use.baseURL;
  }

  onTestEnd(test, result) {
    const id = idOfTitle(test.title);
    const project = test.parent.project()?.name ?? '';
    const file = path.relative(this.root, test.location.file).split(path.sep).join('/');
    if (project === 'setup' || file === 'tests/seed.spec.ts') return;
    // test.outcome() is final only after the last retry; later calls overwrite earlier ones.
    this.tests.set(test.id, {
      id,
      title: test.title,
      file,
      project,
      outcome: OUTCOME[test.outcome()] ?? result.status,
    });
  }

  onEnd(result) {
    const { byId, problems } = loadCatalog(this.root);
    const runs = [...this.tests.values()];
    const projects = [...new Set(runs.map((t) => t.project))].sort((a, b) => a.localeCompare(b));
    const casesWithTests = new Set(runs.map((t) => t.id).filter(Boolean));

    const rows = [...byId.values()]
      .filter((c) => c.status !== 'Draft' && c.status !== 'Deprecated')
      .sort((a, b) => (a.requirement ?? '~').localeCompare(b.requirement ?? '~') || a.id.localeCompare(b.id));

    const totals = { passed: 0, failed: 0, flaky: 0, skipped: 0, notRun: 0 };
    const lines = rows.map((c) => {
      const mine = runs.filter((t) => t.id === c.id);
      const perProject = projects.map((p) => {
        const outcomes = mine.filter((t) => t.project === p).map((t) => t.outcome);
        if (!outcomes.length) return '—';
        const r = combine(outcomes);
        totals[r] += 1;
        return ICON[r];
      });
      if (!mine.length) totals.notRun += 1;
      const files = [...new Set(mine.map((t) => t.file))].join('<br>') || '—';
      const testCount = new Set(mine.map((t) => t.title)).size;
      return `| ${cell(c.requirement)} | [${c.id}](../${c.file}#L${c.line}) | ${cell(c.title)} | ${cell(c.priority)} | ${cell(c.status)} | ${testCount || '—'} | ${files} | ${perProject.join(' | ')} |`;
    });

    const orphans = runs.filter((t) => !t.id || !byId.has(t.id));
    const awaiting = [...byId.values()].filter((c) => c.status === 'Approved' && !casesWithTests.has(c.id));

    const out = [
      '# Traceability report',
      '',
      `Generated ${new Date().toISOString()} · run status **${result.status}** · ${this.baseURL ?? ''}` +
        (process.env.TEST_ENV ? ` · env \`${process.env.TEST_ENV}\`` : ''),
      '',
      `Case × browser results: ✅ ${totals.passed} passed · ❌ ${totals.failed} failed · ⚠️ ${totals.flaky} flaky · ` +
        `⏭️ ${totals.skipped} skipped · ${totals.notRun} case(s) not run in this run.`,
      '',
      `| Requirement | Case | Title | Priority | Status | Tests | Spec | ${projects.join(' | ')} |`,
      `|---|---|---|---|---|---|---|${projects.map(() => '---').join('|')}|`,
      ...lines,
      '',
    ];
    if (awaiting.length) {
      out.push(
        '## Approved, awaiting automation',
        '',
        ...awaiting.map((c) => `- ${c.id} — ${c.title} (${c.file})`),
        '',
      );
    }
    if (orphans.length) {
      out.push('## Tests without an approved case', '', ...orphans.map((t) => `- ${t.file}: "${t.title}"`), '');
    }
    if (problems.length) out.push('## Catalog problems', '', ...problems.map((p) => `- ${p}`), '');

    const target = path.resolve(this.root, this.outputFile);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, out.join('\n'));
    this.writeJiraResults(byId, runs, projects, result);
  }

  /** reports/jira-results.json: Jira key -> its cases with status and outcome; read by scripts/jira-sync.mjs. */
  writeJiraResults(byId, runs, projects, result) {
    const JIRA_KEY = /^[A-Z][A-Z0-9]+-\d+$/;
    const requirements = {};
    for (const c of byId.values()) {
      if (!c.requirement || c.status === 'Draft' || c.status === 'Deprecated') continue;
      const outcomes = runs.filter((t) => t.id === c.id).map((t) => t.outcome);
      const entry = { title: c.title, status: c.status, outcome: outcomes.length ? combine(outcomes) : 'notRun' };
      for (const key of c.requirement.split(/[,\s]+/).filter((k) => JIRA_KEY.test(k))) {
        (requirements[key] ??= { cases: {} }).cases[c.id] = entry;
      }
    }
    const file = path.resolve(this.root, path.dirname(this.outputFile), 'jira-results.json');
    fs.writeFileSync(file, JSON.stringify({ projects, runStatus: result.status, requirements }, null, 2));
  }

  printsToStdio() {
    return false;
  }
}
