// @vitest-environment jsdom
// Failure Intelligence: groups with the rule that chose their category, evidence, expandable occurrences, filters.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { FailureIntelligence } from '@shared/types';
import { FailuresPage } from '../../web/src/pages/Failures';
import { mockApi } from './helpers';

const DATA: FailureIntelligence = {
  generatedAt: '2026-12-16T12:00:00Z',
  runsConsidered: 2,
  failedResults: 1,
  groups: [
    {
      signatureId: 1,
      category: 'assertion',
      rule: '"expect(received).toBeGreaterThanOrEqual" in the error: a check in the test did not get the expected value',
      fingerprint: 'assertion | Error: expect(received) | at tests/approvals/x.spec.ts',
      sampleMessage: 'Error: expect(received).toBeGreaterThanOrEqual(expected)',
      evidence: ['Expected: >= 39100', 'Received: NaN'],
      firstSeen: '2026-12-15T08:43:45Z',
      lastSeen: '2026-12-15T08:43:45Z',
      occurrences: 1,
      runs: 1,
      tests: [{ caseId: 'BUD-03', title: 'BUD-03 approve', project: 'chromium-isolated', historyKey: 'h' }],
      projects: ['chromium-isolated'],
      passedSince: 0,
      notRunSince: 1,
      latest: [
        {
          resultId: 10,
          runId: 'local:r1',
          runStartedAt: '2026-12-15T08:43:45Z',
          caseId: 'BUD-03',
          title: 'BUD-03 approve',
          project: 'chromium-isolated',
          status: 'failed',
          message: 'Error: expect(received)',
        },
      ],
      builds: [3],
      workflows: [],
      features: ['budget-holder'],
      suggestion: 'Compare expected and received values.',
      alsoPasses: false,
      defects: [{ ref: 'P2P-42', via: 'failure' }],
    },
  ],
  byCategory: [{ category: 'assertion', occurrences: 1, groups: 1 }],
  perRun: [{ runId: 'local:r1', startedAt: '2026-12-15T08:43:45Z', counts: { assertion: 1 } }],
  intermittent: [
    {
      caseId: 'SGN-01',
      title: 'SGN-01 requester',
      project: 'chromium',
      sequence: [
        { runId: 'local:r1', startedAt: '2026-12-15T08:00:00Z', status: 'failed', retried: false, buildNo: 2 },
        { runId: 'local:r2', startedAt: '2026-12-16T08:00:00Z', status: 'passed', retried: true, buildNo: 3 },
      ],
      failures: 1,
      passes: 1,
      flips: 1,
      flakeRate: 1,
      firstFailAt: '2026-12-15T08:00:00Z',
      lastFailAt: '2026-12-15T08:00:00Z',
      retriedPasses: 1,
      lastStatus: 'passed',
      failedOnBuilds: [2],
    },
  ],
  retriedPasses: [],
  rules: [
    { category: 'network', rule: 'Matched text in the error: the browser or test could not reach the server' },
    { category: 'product', rule: 'Never assigned automatically: a product defect needs a person' },
  ],
};

describe('FailuresPage', () => {
  it('shows each group with the rule that chose its category and the quoted evidence', async () => {
    mockApi({ 'GET /api/failures': DATA });
    render(<FailuresPage params={new URLSearchParams()} />);
    expect(await screen.findByText(/Why this category:/)).toBeTruthy();
    expect(screen.getByText(/a check in the test did not get the expected value/)).toBeTruthy();
    expect(screen.getByText('Received: NaN')).toBeTruthy();
    expect(screen.getByText(/1 not run since/)).toBeTruthy();
    expect(screen.getByText(/Never assigned automatically/)).toBeTruthy();
    // The intermittent table explains itself instead of calling the test flaky.
    expect(screen.getByText(/is not proven flaky/)).toBeTruthy();
  });

  it('expands a group to its occurrences, linked to their runs', async () => {
    mockApi({ 'GET /api/failures': DATA });
    render(<FailuresPage params={new URLSearchParams()} />);
    const toggle = await screen.findByRole('button', { name: 'Show occurrences' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    const table = screen.getByRole('table', { name: 'Occurrences of this failure' });
    expect(within(table).getByRole('link', { name: /2026/ }).getAttribute('href')).toBe('#/runs?run=local%3Ar1');
    expect(screen.getByText(/Fingerprint:/)).toBeTruthy();
  });

  it('filters by category through the address bar, and asks the API for that category', async () => {
    const calls = mockApi({ 'GET /api/failures': DATA });
    const { rerender } = render(<FailuresPage params={new URLSearchParams()} />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Category' }), 'assertion');
    expect(window.location.hash).toBe('#/failures?category=assertion');
    rerender(<FailuresPage params={new URLSearchParams('category=assertion')} />);
    await screen.findByText(/\(filtered\)/);
    expect(calls.map((c) => c.path)).toContain('/api/failures?category=assertion');
  });

  it('says so when no failure is recorded', async () => {
    mockApi({
      'GET /api/failures': { ...DATA, failedResults: 0, groups: [], byCategory: [], intermittent: [], perRun: [] },
    });
    render(<FailuresPage params={new URLSearchParams()} />);
    expect(await screen.findByText('No failed results recorded')).toBeTruthy();
  });
});
