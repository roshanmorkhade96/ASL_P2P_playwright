import { FlaskConical, GitBranch, Menu, Moon, Sun, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { IntegrationInfo } from '@shared/types';
import { Badge } from './components/ui/primitives';
import { useApi } from './lib/api';
import { AuthProvider } from './lib/auth';
import { LiveProvider, useLive } from './lib/live';
import { UserMenu } from './components/SignIn';
import { RequirementsPage } from './pages/Requirements';
import { href, useRoute } from './lib/router';
import { cn } from './lib/utils';
import { NAV } from './nav';
import { AgentsPage } from './pages/Agents';
import { AuditPage } from './pages/Audit';
import { BuildsPage } from './pages/Builds';
import { CodeChangesPage } from './pages/CodeChanges';
import { SuitesPage } from './pages/Suites';
import { ManualValidationPage } from './pages/ManualValidation';
import { NotificationBell, NotificationsPage } from './pages/Notifications';
import { FailuresPage } from './pages/Failures';
import { GitHubPage } from './pages/GitHub';
import { ImpactPage } from './pages/Impact';
import { OverviewPage } from './pages/Overview';
import { PlannedPage } from './pages/Planned';
import { ReportsPage } from './pages/Reports';
import { RunsPage } from './pages/Runs';
import { SettingsPage } from './pages/Settings';
import { TestCasesPage } from './pages/TestCases';
import { TraceabilityPage } from './pages/Traceability';
import { WorkflowsPage } from './pages/Workflows';

type Theme = 'light' | 'dark';

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('qa-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('qa-theme', theme);
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))];
}

function IntegrationSummary() {
  const { data } = useApi<IntegrationInfo[]>('/api/integrations');
  if (!data) return null;
  const errors = data.filter((i) => i.state === 'error').length;
  const ok = data.filter((i) => i.state === 'connected' || i.state === 'available').length;
  return (
    <a href={href('/settings')} className="hidden sm:block" title="Integration status">
      <Badge tone={errors ? 'critical' : 'neutral'}>
        {ok}/{data.length} integrations ready{errors ? ` · ${errors} error` : ''}
      </Badge>
    </a>
  );
}

const LIVE_LABEL = {
  open: ['Live', 'Live updates are connected', 'bg-good'],
  connecting: ['Connecting', 'Connecting to live updates', 'bg-ink-3'],
  reconnecting: ['Reconnecting', 'Live updates are disconnected; retrying. Data may be stale.', 'bg-warning'],
  unsupported: ['No live updates', 'This browser does not support live updates; reload to refresh', 'bg-ink-3'],
} as const;

function LiveIndicator() {
  const { state } = useLive();
  const [label, title, dot] = LIVE_LABEL[state];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2" title={title} role="status">
      <span className={cn('h-2 w-2 rounded-full', dot)} aria-hidden />
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}

function RepoBadge() {
  const { data } = useApi<{ branch: string | null }>('/api/repo/commits?limit=1');
  if (!data?.branch) return null;
  return (
    <span className="hidden items-center gap-1 text-xs text-ink-2 md:inline-flex" title="Current git branch">
      <GitBranch className="h-3.5 w-3.5" aria-hidden /> {data.branch}
    </span>
  );
}

function Shell() {
  const route = useRoute();
  const [theme, toggleTheme] = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const current = NAV.find((n) => n.path === route.path) ?? null;

  useEffect(() => {
    document.title = `${current?.label ?? 'Not found'} · QA Command Center`;
  }, [current]);

  let page;
  if (route.path === '/') page = <OverviewPage />;
  else if (route.path === '/requirements') page = <RequirementsPage params={route.params} />;
  else if (route.path === '/agents') page = <AgentsPage params={route.params} />;
  else if (route.path === '/workflows') page = <WorkflowsPage params={route.params} />;
  else if (route.path === '/runs') page = <RunsPage params={route.params} />;
  else if (route.path === '/reports') page = <ReportsPage />;
  else if (route.path === '/builds') page = <BuildsPage params={route.params} />;
  else if (route.path === '/cases') page = <TestCasesPage params={route.params} />;
  else if (route.path === '/code') page = <CodeChangesPage params={route.params} />;
  else if (route.path === '/suites') page = <SuitesPage params={route.params} />;
  else if (route.path === '/manual') page = <ManualValidationPage params={route.params} />;
  else if (route.path === '/settings') page = <SettingsPage />;
  else if (route.path === '/notifications') page = <NotificationsPage />;
  else if (route.path === '/github') page = <GitHubPage />;
  else if (route.path === '/impact') page = <ImpactPage params={route.params} />;
  else if (route.path === '/jira') page = <TraceabilityPage params={route.params} />;
  else if (route.path === '/failures') page = <FailuresPage params={route.params} />;
  else if (route.path === '/audit') page = <AuditPage params={route.params} />;
  else if (current?.phase) page = <PlannedPage item={current} />;
  else
    page = (
      <div className="p-6">
        <h1 className="text-lg font-semibold">Page not found</h1>
        <a className="text-accent hover:underline" href={href('/')}>
          Back to Overview
        </a>
      </div>
    );

  return (
    <div className="flex h-full">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 w-64 shrink-0 border-r border-border bg-surface transition-transform lg:static lg:translate-x-0',
          menuOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Main navigation"
      >
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <FlaskConical className="h-5 w-5 text-accent" aria-hidden />
          <div className="leading-tight">
            <p className="text-sm font-semibold">QA Command Center</p>
            <p className="text-xs text-ink-2">ASL Procure-to-Payment</p>
          </div>
          <button
            className="ml-auto cursor-pointer p-1 lg:hidden"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex flex-col gap-0.5 p-2">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = item.path === route.path;
            return (
              <a
                key={item.path}
                href={href(item.path)}
                aria-current={active ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm',
                  active ? 'bg-accent/10 font-medium text-accent' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1 truncate">{item.label}</span>
                {item.phase && (
                  <span
                    className="rounded border border-border px-1 text-[10px] text-ink-3"
                    title={`Built in phase ${item.phase}`}
                  >
                    P{item.phase}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
      </aside>
      {menuOpen && (
        <div className="fixed inset-0 z-20 bg-black/30 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
          <button className="cursor-pointer p-1 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="truncate text-base font-semibold">{current?.label ?? 'Not found'}</h1>
          <div className="ml-auto flex items-center gap-3">
            <LiveIndicator />
            <RepoBadge />
            <IntegrationSummary />
            <NotificationBell />
            <UserMenu />
            <button
              className="cursor-pointer rounded-md p-1.5 text-ink-2 hover:bg-surface-2"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">{page}</main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <LiveProvider>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </LiveProvider>
  );
}
