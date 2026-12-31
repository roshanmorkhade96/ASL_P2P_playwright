// @vitest-environment jsdom
// Shared states every page uses: loading, error with retry, data, and a failed refresh that keeps the last data.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AsyncView, Freshness, NotAvailable } from '../../web/src/components/states';
import { useApi } from '../../web/src/lib/api';
import { mockApi } from './helpers';

function Probe() {
  const state = useApi<{ n: number }>('/api/probe');
  return (
    <>
      <Freshness state={state} />
      <AsyncView state={state}>{(d) => <p>value {d.n}</p>}</AsyncView>
    </>
  );
}

describe('states', () => {
  it('shows loading, then the data', async () => {
    mockApi({ 'GET /api/probe': { n: 7 } });
    render(<Probe />);
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect(await screen.findByText('value 7')).toBeTruthy();
    expect(screen.getByText(/^Updated /)).toBeTruthy();
  });

  it('shows an error with Retry, and loads on retry', async () => {
    let fail = true;
    mockApi({
      'GET /api/probe': () => (fail ? Response.json({ error: 'database is locked' }, { status: 500 }) : { n: 1 }),
    });
    render(<Probe />);
    expect(await screen.findByText('Could not load this data')).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('value 1')).toBeTruthy();
  });

  it('keeps the last data when a refresh fails, and says so', async () => {
    let fail = false;
    mockApi({ 'GET /api/probe': () => (fail ? Response.json({ error: 'offline' }, { status: 503 }) : { n: 3 }) });
    render(<Probe />);
    await screen.findByText('value 3');
    fail = true;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText(/Refresh failed/)).toBeTruthy();
    expect(screen.getByText('value 3')).toBeTruthy(); // never blank, never another resource's data
  });

  it('says plainly when something is not available, without numbers', () => {
    render(<NotAvailable title="GitHub is not configured">Set GITHUB_TOKEN.</NotAvailable>);
    expect(screen.getByText('GitHub is not configured')).toBeTruthy();
    expect(screen.queryByText(/\d/)).toBeNull();
  });
});
