import { describe, expect, it } from 'vitest';
import type { LinkedTest } from '../shared/types.ts';
import { analyzeImpact, onlyScripts } from '../server/impact/analyze.ts';
import { buildGraph, parseMembers, reachOf, stripJsonComments } from '../server/impact/graph.ts';
import { impactReport } from '../server/impact/report.ts';
import { openDb } from '../server/db/index.ts';
import { loadCases } from '../server/repo/cases.ts';
import type { DiffFile } from '../server/repo/changes.ts';
import { caseFileSources, requirementDocs } from '../server/trace/sources.ts';
import { gitRepo, tempRepo } from './helpers.ts';

// A miniature framework with the same shape as the real one.
const FILES: Record<string, string> = {
  'tsconfig.json': `{
  // comment
  "compilerOptions": {
    "paths": {
      "@pages/*": ["./src/pages/*"],
      "@fixtures": ["./src/fixtures/index.ts"],
      "@data/*": ["./src/data/*"],
    }
  },
  "include": ["src/**/*.ts", "tests/**/*.ts"]
}
`,
  'src/pages/BasePage.ts': `export class BasePage {
  toast() {
    return 1;
  }
}
`,
  'src/pages/LoginPage.ts': `import { BasePage } from './BasePage';
import { users } from '@data/users';

export class LoginPage extends BasePage {
  readonly continueButton: string;
  readonly roleSelect: string;

  constructor() {
    super();
    this.continueButton = 'continue';
    this.roleSelect = 'role';
  }

  async loginAs(role: string) {
    return role + users.requester;
  }

  async goto() {
    return 'login';
  }
}
`,
  'src/pages/ReportPage.ts': `export class ReportPage {
  async open() {
    return 'report';
  }
}
`,
  'src/data/users.ts': `export const users = {
  requester: 'requester',
  budgetHolder: 'budget',
};
`,
  'src/fixtures/index.ts': `import { test as base } from '@playwright/test';
import { LoginPage } from '@pages/LoginPage';
import { ReportPage } from '@pages/ReportPage';

export const test = base.extend<{ loginPage: LoginPage; reportPage: ReportPage; loggedIn: LoginPage }>({
  loginPage: async ({ page }, use) => use(new LoginPage()),
  reportPage: async ({ page }, use) => use(new ReportPage()),
  loggedIn: async ({ loginPage }, use) => {
    await loginPage.loginAs('Requester');
    await use(loginPage);
  },
});
`,
  'tests/auth/login.spec.ts': `import { test } from '@fixtures';

test('LGN-01 continue is shown', async ({ loginPage }) => {
  await loginPage.goto();
  loginPage.continueButton;
});

test('LGN-02 role list', async ({ loginPage }) => {
  await loginPage.goto();
  loginPage.roleSelect;
});

test('LGN-03 signs in', async ({ loggedIn }) => {
  loggedIn;
});
`,
  'tests/reports/report.spec.ts': `import { test } from '@fixtures';

test('RPT-01 opens', async ({ reportPage }) => {
  await reportPage.open();
});
`,
  'test-cases/auth/login.md': `# Login

Requirement: REQ-01 — requirements/REQ-01-pack.md, section "Sign-in"

## Cases

### LGN-01 — Continue is shown
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-01
- **Automated in:** tests/auth/login.spec.ts

**Steps:**
1. Open login.

### LGN-02 — Role list
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-01
- **Automated in:** tests/auth/login.spec.ts

### LGN-03 — Signs in
- **Status:** Approved
- **Priority:** High
- **Requirement:** REQ-01

## Notes for automation
Nothing.
`,
  'test-cases/reports/report.md': `# Reports

Requirement: REQ-01 — requirements/REQ-01-pack.md, section "Reports"

## Cases

### RPT-01 — Opens
- **Status:** Automated
- **Priority:** Low
- **Requirement:** REQ-01
`,
  'requirements/REQ-01-pack.md': `# REQ-01 — Pack

Intro.

## Sign-in

Users sign in.

## Reports

Reports open.
`,
  'package.json': `{
  "name": "x",
  "scripts": {
    "test": "playwright test",
    "lint": "oxlint"
  },
  "devDependencies": {
    "@playwright/test": "1.0.0"
  }
}
`,
};

const TESTS: LinkedTest[] = [
  { title: 'LGN-01 continue is shown', file: 'tests/auth/login.spec.ts', line: 3, projects: ['chromium'], tags: [] },
  { title: 'LGN-02 role list', file: 'tests/auth/login.spec.ts', line: 8, projects: ['chromium'], tags: [] },
  { title: 'LGN-03 signs in', file: 'tests/auth/login.spec.ts', line: 13, projects: ['chromium'], tags: [] },
  { title: 'RPT-01 opens', file: 'tests/reports/report.spec.ts', line: 3, projects: ['chromium'], tags: [] },
];

function setup(files = FILES) {
  const root = tempRepo(files);
  const { inventory } = loadCases(root, { list: TESTS, listedAt: 'now' }, null);
  const run = (changes: DiffFile[], read: Record<string, string> = {}) =>
    analyzeImpact({
      files: changes,
      graph: buildGraph(root),
      tests: TESTS,
      cases: inventory.cases,
      readLines: (f) => (read[f] ?? files[f])?.split('\n') ?? null,
      sources: caseFileSources(
        root,
        inventory.cases.map((c) => c.file),
      ),
      docs: requirementDocs(root),
      latest: new Map(),
    });
  return { root, run, cases: inventory.cases };
}

const levels = (r: ReturnType<ReturnType<typeof setup>['run']>) =>
  Object.fromEntries(r.tests.map((t) => [t.title.split(' ')[0], t.level]));

describe('dependency graph', () => {
  it('reads tsconfig aliases with comments, fixtures and what each spec reaches', () => {
    expect(JSON.parse(stripJsonComments(FILES['tsconfig.json'])).include).toEqual(['src/**/*.ts', 'tests/**/*.ts']);
    const { root } = setup();
    const g = buildGraph(root);
    expect([...g.fixtures.keys()]).toEqual(['loginPage', 'reportPage', 'loggedIn']);
    expect(g.fixtures.get('loggedIn')!.deps).toEqual(['loginPage']);
    expect(g.fixtures.get('loginPage')!.modules).toEqual(['src/pages/LoginPage.ts']);
    const reach = reachOf(g, 'tests/auth/login.spec.ts');
    expect(reach.modules.get('src/pages/LoginPage.ts')).toEqual([
      'tests/auth/login.spec.ts',
      'fixture loginPage',
      'src/pages/LoginPage.ts',
    ]);
    expect(reach.modules.get('src/data/users.ts')).toEqual([
      'tests/auth/login.spec.ts',
      'fixture loginPage',
      'src/pages/LoginPage.ts',
      'src/data/users.ts',
    ]);
    expect(reach.modules.has('src/pages/ReportPage.ts')).toBe(false);
  });

  it('splits a class into members but not a function body', () => {
    const m = parseMembers(FILES['src/pages/LoginPage.ts'].split('\n'));
    expect(m.map((x) => `${x.name}:${x.start}`)).toEqual([
      'LoginPage:4',
      'continueButton:5',
      'roleSelect:6',
      'constructor:8',
      'loginAs:14',
      'goto:18',
    ]);
    const fn = parseMembers(['export function f() {', '  if (x) {', '    return 1;', '  }', '}']);
    expect(fn.map((x) => x.name)).toEqual(['f']);
  });
});

describe('change impact', () => {
  it('a changed test body affects only that test; shared lines affect every test in the spec', () => {
    const { run } = setup();
    const one = run([{ path: 'tests/auth/login.spec.ts', oldPath: null, kind: 'modified', ranges: [[9, 9]] }]);
    expect(levels(one)).toEqual({ 'LGN-02': 'direct' });
    expect(one.cases.map((c) => [c.id, c.level])).toEqual([['LGN-02', 'direct']]);
    const shared = run([{ path: 'tests/auth/login.spec.ts', oldPath: null, kind: 'modified', ranges: [[1, 1]] }]);
    expect(Object.keys(levels(shared)).sort()).toEqual(['LGN-01', 'LGN-02', 'LGN-03']);
  });

  it('a changed locator in a constructor reaches the tests that name it, others at file level', () => {
    const { run } = setup();
    // line 10: this.continueButton = 'continue';
    const r = run([{ path: 'src/pages/LoginPage.ts', oldPath: null, kind: 'modified', ranges: [[10, 10]] }]);
    expect(r.files[0].members).toEqual(['continueButton']);
    expect(levels(r)).toEqual({
      'LGN-01': 'uses-changed-member',
      'LGN-02': 'uses-changed-file',
      'LGN-03': 'uses-changed-file',
    });
    expect(r.tests.find((t) => t.title.startsWith('LGN-01'))!.reasons[0].members).toEqual(['continueButton']);
  });

  it('a changed method reaches a test through the fixture that calls it', () => {
    const { run } = setup();
    // line 15: return role + users.requester;  (inside loginAs, called by the loggedIn fixture)
    const r = run([{ path: 'src/pages/LoginPage.ts', oldPath: null, kind: 'modified', ranges: [[15, 15]] }]);
    expect(r.files[0].members).toEqual(['loginAs']);
    expect(levels(r)['LGN-03']).toBe('uses-changed-member');
    expect(r.tests.find((t) => t.title.startsWith('LGN-03'))!.reasons[0].members).toEqual(['loggedIn']);
    expect(levels(r)['RPT-01']).toBeUndefined(); // the report spec never reaches LoginPage
  });

  it('a data change reaches through the page object that imports it', () => {
    const { run } = setup();
    const r = run([{ path: 'src/data/users.ts', oldPath: null, kind: 'modified', ranges: [[2, 2]] }]);
    expect(r.files[0].members).toEqual(['requester']);
    expect(levels(r)['LGN-03']).toBe('uses-changed-member');
    expect(levels(r)['RPT-01']).toBeUndefined();
  });

  it('a fixture change reaches only the specs that use that fixture', () => {
    const { run } = setup();
    const r = run([{ path: 'src/fixtures/index.ts', oldPath: null, kind: 'modified', ranges: [[7, 7]] }]); // reportPage
    expect(r.files[0].members).toEqual(['reportPage']);
    expect(levels(r)).toEqual({ 'RPT-01': 'uses-changed-member' });
    const header = run([{ path: 'src/fixtures/index.ts', oldPath: null, kind: 'modified', ranges: [[2, 2]] }]);
    expect(new Set(Object.values(levels(header)))).toEqual(new Set(['framework-wide']));
  });

  it('npm script changes affect no test; dependency changes affect every test', () => {
    const { run } = setup();
    expect(onlyScripts(FILES['package.json'].split('\n'), [[4, 4]])).toBe(true);
    expect(run([{ path: 'package.json', oldPath: null, kind: 'modified', ranges: [[4, 4]] }]).tests).toEqual([]);
    const deps = run([{ path: 'package.json', oldPath: null, kind: 'modified', ranges: [[8, 8]] }]);
    expect(deps.tests).toHaveLength(4);
    expect(deps.files[0].note).toMatch(/every test/);
  });

  it('a case file change marks the cases whose block changed; a requirement section marks its cases', () => {
    const { run } = setup();
    // login.md line 15: "1. Open login." inside LGN-01
    const text = run([{ path: 'test-cases/auth/login.md', oldPath: null, kind: 'modified', ranges: [[15, 15]] }]);
    expect(text.cases.map((c) => [c.id, c.level])).toEqual([['LGN-01', 'case-text']]);
    expect(text.tests).toEqual([]);
    const intro = run([{ path: 'test-cases/auth/login.md', oldPath: null, kind: 'modified', ranges: [[3, 3]] }]);
    expect(intro.cases).toEqual([]);
    // REQ-01-pack.md line 11: "Reports open." in section "Reports"
    const req = run([{ path: 'requirements/REQ-01-pack.md', oldPath: null, kind: 'modified', ranges: [[11, 11]] }]);
    expect(req.files[0].members).toEqual(['Reports']);
    expect(req.cases.map((c) => [c.id, c.level])).toEqual([['RPT-01', 'requirement-section']]);
  });

  it('a deleted spec lists the cases that named it, and non-test files affect nothing', () => {
    const { run } = setup();
    const del = run([{ path: 'tests/auth/login.spec.ts', oldPath: null, kind: 'deleted', ranges: null }]);
    expect(del.cases.map((c) => c.id)).toEqual(['LGN-01', 'LGN-02']);
    const other = run([
      { path: 'dashboard/server/app.ts', oldPath: null, kind: 'modified', ranges: [[1, 1]] },
      { path: '.github/workflows/ci.yml', oldPath: null, kind: 'modified', ranges: [[1, 1]] },
    ]);
    expect(other.tests).toEqual([]);
    expect(other.files.map((f) => f.note)).toEqual([
      'Dashboard code: not used by the tests.',
      'CI workflow: changes how tests are run in GitHub Actions, not what they test.',
    ]);
  });
});

describe('impact report from git', () => {
  it("places a commit's changed lines in the commit's version of the file, not the working tree's", async () => {
    const r = gitRepo(FILES);
    const spec = FILES['tests/auth/login.spec.ts'].replace('loginPage.roleSelect;', 'loginPage.roleSelect; // edited');
    r.write('tests/auth/login.spec.ts', spec);
    const sha = r.commit('edit LGN-02');
    // An uncommitted edit adds lines at the top: in the working tree, line 10 now belongs to another test.
    r.write('tests/auth/login.spec.ts', `// a\n// b\n// c\n${spec}`);
    const { db } = openDb(':memory:');
    const cases = loadCases(r.root, { list: TESTS, listedAt: 'now' }, null).inventory.cases;
    const report = await impactReport(
      { root: r.root, db, remoteUrl: null, casesAndTests: async () => ({ cases, tests: TESTS, testsError: null }) },
      'commit',
      sha.slice(0, 8),
    );
    expect(report.label).toBe(`Commit ${sha.slice(0, 7)}`);
    expect(report.tests.map((t) => t.title)).toEqual(['LGN-02 role list']);
    expect(report.commit?.subject).toBe('edit LGN-02');
    const working = await impactReport(
      { root: r.root, db, remoteUrl: null, casesAndTests: async () => ({ cases, tests: TESTS, testsError: null }) },
      'working',
    );
    // Lines 1-3 were added above the first test: shared lines, so every test of that spec is listed.
    expect(working.tests.map((t) => t.title).sort()).toEqual([
      'LGN-01 continue is shown',
      'LGN-02 role list',
      'LGN-03 signs in',
    ]);
  });

  it('traces what changed between two commits (two builds), and refuses an unknown one (Phase 9)', async () => {
    const r = gitRepo(FILES);
    const from = r.g('rev-parse', 'HEAD');
    r.write(
      'tests/auth/login.spec.ts',
      FILES['tests/auth/login.spec.ts'].replace('loginPage.roleSelect;', 'loginPage.roleSelect; // edited'),
    );
    r.commit('edit LGN-02');
    r.write('README.md', 'docs only\n');
    const to = r.commit('docs');
    const { db } = openDb(':memory:');
    const cases = loadCases(r.root, { list: TESTS, listedAt: 'now' }, null).inventory.cases;
    const deps = {
      root: r.root,
      db,
      remoteUrl: null,
      casesAndTests: async () => ({ cases, tests: TESTS, testsError: null }),
    };
    const report = await impactReport(deps, 'range', from.slice(0, 8), to.slice(0, 8));
    expect(report.label).toBe(`Changes from ${from.slice(0, 7)} to ${to.slice(0, 7)}`);
    expect(report.files.map((f) => f.path).sort()).toEqual(['README.md', 'tests/auth/login.spec.ts']);
    expect(report.tests.map((t) => t.title)).toEqual(['LGN-02 role list']);
    await expect(impactReport(deps, 'range', from, 'deadbeef')).rejects.toThrow(/Both commits must exist/);
  });

  it('refuses an unknown commit', async () => {
    const r = gitRepo({ 'a.txt': 'a\n' });
    const { db } = openDb(':memory:');
    await expect(
      impactReport(
        { root: r.root, db, remoteUrl: null, casesAndTests: async () => ({ cases: [], tests: [], testsError: null }) },
        'commit',
        'deadbeef',
      ),
    ).rejects.toThrow(/not found/);
  });
});

describe('traceability', () => {
  it('uses the requirement document the case files cite, and counts results per section', async () => {
    const { traceability } = await import('../server/trace/matrix.ts');
    const root = tempRepo({
      ...FILES,
      'requirements/REQ-01-a-open-questions.md': '# REQ-01 open questions\n\n## Answers\n',
    });
    const { inventory } = loadCases(root, { list: TESTS, listedAt: 'now' }, null);
    const { db } = openDb(':memory:');
    db.prepare(
      `INSERT INTO test_run (run_id, source, started_at, total, passed, failed, ingested_at) VALUES ('r1', 'local', '2026-12-15T08:00:00Z', 2, 1, 1, 'now')`,
    ).run();
    db.prepare(
      `INSERT INTO test_result (run_id, case_id, title, project, status) VALUES ('r1', 'LGN-01', 'LGN-01 continue is shown', 'chromium', 'passed'), ('r1', 'RPT-01', 'RPT-01 opens', 'chromium', 'failed')`,
    ).run();
    const t = await traceability({
      root,
      db,
      cases: inventory.cases,
      testsListed: true,
      testsError: null,
      orphanTests: [],
      jiraProject: null,
      jiraIssues: new Map(),
      jiraConnected: false,
    });
    const req = t.requirements[0];
    expect(req).toMatchObject({ id: 'REQ-01', doc: 'requirements/REQ-01-pack.md', title: 'REQ-01 — Pack' });
    expect(req.sections.map((s) => [s.name, s.line, s.cases, s.passing, s.failing])).toEqual([
      ['Sign-in', 5, 3, 1, 0],
      ['Reports', 9, 1, 0, 1],
    ]);
    expect(t.gaps.failingLatest).toEqual(['RPT-01']);
    expect(t.gaps.approvedWithoutTest).toEqual([]); // LGN-03 is Approved and has a test
    expect(t.defectsNote).toMatch(/Jira is not connected/);
  });
});
