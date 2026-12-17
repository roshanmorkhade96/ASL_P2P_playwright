import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain JS module from the framework
import { loadCatalog } from '../../scripts/case-catalog.mjs';
import { caseMetrics } from '../server/metrics/cases.ts';
import { loadCases, parseCaseBlock } from '../server/repo/cases.ts';
import { REPO_ROOT } from '../server/config.ts';
import { parseTestList } from '../server/repo/test-list.ts';
import { CASE_FILE, TEST, tempRepo } from './helpers.ts';

describe('parseCaseBlock', () => {
  it('splits fields, starting point, multi-line steps and expected results', () => {
    const lines = CASE_FILE.split('\n');
    const start = lines.findIndex((l) => l.startsWith('### SGN-01')) + 1;
    const end = lines.findIndex((l) => l.startsWith('### SGN-02'));
    const block = parseCaseBlock(lines.slice(start, end));
    expect(block.fields.Status).toBe('Automated');
    expect(block.fields['Data impact']).toBe('None');
    expect(block.startingPoint).toBe('Signed out, on the login page.');
    expect(block.steps).toEqual(['Choose "Requester" in "Sign in as".', 'Click "Continue". The workspace opens.']);
    expect(block.expected).toEqual(['The heading "My requests" is shown.', 'The side menu is minimal.']);
    expect(block.notes).toBeNull();
  });
});

describe('loadCases', () => {
  const root = tempRepo({
    'test-cases/auth/sign-in.md': CASE_FILE,
    'test-cases/README.md': '### XX-01 — not a case file',
  });

  it('reads every case with the repository parser and links tests by leading case ID', () => {
    const { inventory, details } = loadCases(
      root,
      {
        list: [
          TEST('SGN-01 requester lands'),
          TEST('SGN-02 budget holder'),
          TEST('no id here'),
          TEST('ZZZ-99 unknown'),
        ],
        listedAt: 't',
      },
      null,
    );
    expect(inventory.cases.map((c) => c.id)).toEqual(['SGN-01', 'SGN-02', 'SGN-03', 'SGN-04', 'SGN-05', 'SGN-06']);
    const byId = Object.fromEntries(inventory.cases.map((c) => [c.id, c]));
    expect(byId['SGN-01'].automationState).toBe('automated');
    expect(byId['SGN-01'].approved).toBe('alex, 2026-12-01');
    expect(byId['SGN-01'].feature).toBe('auth/sign-in');
    expect(byId['SGN-01'].featureTitle).toBe('Sign-in');
    expect(byId['SGN-02'].automationState).toBe('has-test-not-marked');
    expect(byId['SGN-02'].approved).toBeNull(); // "—" is not an approval
    expect(byId['SGN-03'].automationState).toBe('not-automated');
    expect(byId['SGN-03'].requirement).toBeNull();
    expect(byId['SGN-06'].automationState).toBe('automated-missing-test');
    expect(inventory.orphanTests.map((t) => t.title)).toEqual(['no id here', 'ZZZ-99 unknown']);
    expect(details.get('SGN-02')?.steps).toEqual(['Choose "Budget Holder".']);
  });

  it('marks links as unverified (not missing) when the test list cannot be read', () => {
    const { inventory } = loadCases(root, null, 'listing failed');
    expect(inventory.testsError).toBe('listing failed');
    const states = Object.fromEntries(inventory.cases.map((c) => [c.id, c.automationState]));
    expect(states['SGN-06']).toBe('automated-unverified');
    expect(states['SGN-02']).toBe('not-automated');
  });

  it('reports parser problems such as duplicate IDs', () => {
    const dup = tempRepo({
      'test-cases/a.md': '# A\n### DUP-01 — one\n- **Status:** Draft\n',
      'test-cases/b.md': '# B\n### DUP-01 — two\n- **Status:** Draft\n',
    });
    expect(loadCases(dup, null, null).inventory.problems.join()).toMatch(/DUP-01 is also defined/);
  });

  it('agrees with the framework catalog on the real repository', () => {
    const { byId } = (loadCatalog as (r: string) => { byId: Map<string, { status: string }> })(REPO_ROOT);
    const { inventory } = loadCases(REPO_ROOT, null, null);
    expect(inventory.cases.length).toBe(byId.size);
    for (const c of inventory.cases) expect(c.status).toBe(byId.get(c.id)?.status);
  });
});

describe('caseMetrics', () => {
  const root = tempRepo({ 'test-cases/auth/sign-in.md': CASE_FILE });

  it('computes coverage over Approved + Automated only', () => {
    const { inventory } = loadCases(root, { list: [TEST('SGN-01 x'), TEST('SGN-02 y')], listedAt: 't' }, null);
    const m = caseMetrics(inventory.cases, true);
    expect(m.total).toBe(6);
    expect(m.coverage.eligible).toBe(3); // SGN-01, SGN-02, SGN-06
    expect(m.coverage.automated).toBe(2); // SGN-01, SGN-06 (status, not test list)
    expect(m.coverage.percent).toBe(66.7);
    expect(m.coverage.approvedNotAutomated).toBe(1);
    expect(m.coverage.excluded).toEqual({ draft: 1, needsUpdate: 1, deprecated: 1, unknown: 0 });
    expect(m.discrepancies.automatedWithoutTest).toEqual(['SGN-06']);
    expect(m.discrepancies.testWithoutAutomatedStatus).toEqual(['SGN-02']);
    expect(m.coverage.byRequirement.find((r) => r.key === 'REQ-02')).toMatchObject({
      eligible: 2,
      automated: 1,
      percent: 50,
    });
  });

  it('lists every status, including those with no cases, in lifecycle order', () => {
    const m = caseMetrics([], true);
    expect(m.byStatus).toEqual([
      { key: 'Draft', count: 0 },
      { key: 'Approved', count: 0 },
      { key: 'Automated', count: 0 },
      { key: 'Needs-update', count: 0 },
      { key: 'Deprecated', count: 0 },
    ]);
    expect(m.coverage.percent).toBeNull(); // nothing eligible: no percentage, not 0%
  });

  it('reports no discrepancies when the test list is unknown', () => {
    const { inventory } = loadCases(root, null, 'x');
    expect(caseMetrics(inventory.cases, false).discrepancies).toEqual({
      automatedWithoutTest: [],
      testWithoutAutomatedStatus: [],
    });
  });
});

describe('parseTestList', () => {
  it('flattens nested suites into tests with repo-relative files and projects', () => {
    const report = {
      config: { rootDir: `${REPO_ROOT}/tests`, projects: [{ name: 'chromium' }, { name: 'firefox' }] },
      suites: [
        {
          suites: [
            {
              specs: [
                {
                  title: 'SGN-01 a',
                  file: 'auth\\sign-in.spec.ts',
                  line: 4,
                  tags: ['smoke'],
                  tests: [{ projectName: 'firefox' }, { projectName: 'chromium' }],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(parseTestList(report, REPO_ROOT)).toEqual({
      projects: ['chromium', 'firefox'],
      tests: [
        {
          title: 'SGN-01 a',
          file: 'tests/auth/sign-in.spec.ts',
          line: 4,
          projects: ['chromium', 'firefox'],
          tags: ['smoke'],
        },
      ],
    });
  });
});
