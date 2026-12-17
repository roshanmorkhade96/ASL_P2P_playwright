// @vitest-environment jsdom
// Keyboard and screen-reader basics: dialogs are labelled and close with Escape, charts have a table view, and
// every navigation item is a named link.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FileViewer } from '../../web/src/components/FileViewer';
import { HBarChart } from '../../web/src/components/HBarChart';
import { NAV } from '../../web/src/nav';
import { mockApi } from './helpers';

describe('accessibility', () => {
  it('the file viewer is a labelled modal dialog that closes with Escape or its button', async () => {
    mockApi({ 'GET /api/repo/file': { path: 'tests/a.spec.ts', content: 'line one\nline two' } });
    const onClose = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    render(<FileViewer path="tests/a.spec.ts" line={2} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'tests/a.spec.ts' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(await within(dialog).findByText('line two')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close file' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('a chart can be read as a table, with the keyboard', async () => {
    const onSelect = vi.fn();
    render(
      <HBarChart
        ariaLabel="Failures by category"
        valueLabel="Failures"
        data={[
          { label: 'Network', value: 3, detail: '1 distinct failure', onSelect },
          { label: 'Assertion', value: 1 },
        ]}
      />,
    );
    expect(
      screen.getByRole('img', { name: /Failures by category \(bar chart; a table view is available\)/ }),
    ).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Show Failures by category as a table' });
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    const table = screen.getByRole('table', { name: 'Failures by category' });
    expect(
      within(table)
        .getAllByRole('row')
        .map((r) => r.textContent),
    ).toEqual(['ItemFailuresDetail', 'Network31 distinct failure', 'Assertion1']);
    await userEvent.click(within(table).getByRole('button', { name: 'Network' }));
    expect(onSelect).toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Show Failures by category as a chart' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('every page in the navigation has a label and is built (no placeholder left)', () => {
    expect(NAV.length).toBeGreaterThan(10);
    for (const item of NAV) {
      expect(item.label.trim()).not.toBe('');
      expect(item.phase).toBeUndefined();
    }
  });
});
