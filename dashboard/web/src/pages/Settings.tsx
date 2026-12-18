import { CheckCircle2, Loader2, PlugZap, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { IntegrationInfo } from '@shared/types';
import { IntegrationBadge } from '../components/badges';
import { RolesAndPermissions } from '../components/RolesAndPermissions';
import { AsyncView, Freshness } from '../components/states';
import { Badge, Button, Card, CardBody, CardHeader } from '../components/ui/primitives';
import { apiPost, useApi } from '../lib/api';
import { formatDateTime } from '../lib/utils';

function IntegrationCard({ i, onChecked }: { i: IntegrationInfo; onChecked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const check = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await apiPost<{ ok: boolean; message: string }>(`/api/integrations/${i.id}/check`));
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message });
    } finally {
      setBusy(false);
      onChecked();
    }
  };

  return (
    <Card>
      <CardHeader title={i.name} subtitle={i.summary} actions={<IntegrationBadge state={i.state} />} />
      <CardBody className="space-y-3 text-sm">
        {i.envVars.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-ink-2">Settings (names only; values are never shown)</p>
            <div className="flex flex-wrap gap-1.5">
              {i.envVars.map((v) => (
                <Badge
                  key={v.name}
                  tone={v.set ? 'good' : v.required ? 'neutral' : 'muted'}
                  title={v.required ? 'Required' : 'Optional'}
                >
                  {v.set ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden />
                  ) : (
                    <XCircle className="h-3 w-3" aria-hidden />
                  )}
                  <span className="font-mono">{v.name}</span>
                  <span className="sr-only">{v.set ? 'set' : 'not set'}</span>
                  {!v.required && <span className="text-ink-3">(optional)</span>}
                </Badge>
              ))}
            </div>
          </div>
        )}
        <ul className="list-disc space-y-0.5 pl-5 text-ink-2">
          {i.setup.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-ink-2">
          <dt>Last checked</dt>
          <dd title={i.lastCheckedAt ?? undefined}>{i.lastCheckedAt ? formatDateTime(i.lastCheckedAt) : 'never'}</dd>
          <dt>Last success</dt>
          <dd title={i.lastSuccessAt ?? undefined}>{i.lastSuccessAt ? formatDateTime(i.lastSuccessAt) : 'never'}</dd>
          {i.lastError && (
            <>
              <dt>Last error</dt>
              <dd className="text-critical-ink">{i.lastError}</dd>
            </>
          )}
        </dl>
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {i.checkable ? (
            <Button size="sm" onClick={() => void check()} disabled={busy}>
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <PlugZap className="h-3.5 w-3.5" aria-hidden />
              )}
              Test connection
            </Button>
          ) : null}
          {i.checkNote && <span className="text-xs text-ink-3">{i.checkNote}</span>}
        </div>
        {result && (
          <p role="status" className={result.ok ? 'text-sm text-good-ink' : 'text-sm text-critical-ink'}>
            {result.ok ? 'Check passed: ' : 'Check failed: '}
            {result.message}
          </p>
        )}
      </CardBody>
    </Card>
  );
}

export function SettingsPage() {
  const state = useApi<IntegrationInfo[]>('/api/integrations');
  return (
    <div className="mx-auto max-w-[1400px] space-y-3 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-ink-2">
          "Connected" appears only after a real check succeeds; a setting that is merely present shows as "Configured".
          Settings are read from the repository's <span className="font-mono">.env</span> (and{' '}
          <span className="font-mono">.env.&lt;TEST_ENV&gt;</span>) by the dashboard server and never sent to the
          browser. Restart the dashboard after changing them. Every connection test is recorded in the audit log.
        </p>
        <Freshness state={state} />
      </div>
      <AsyncView state={state}>
        {(list) => (
          <div className="grid gap-4 lg:grid-cols-2">
            {list.map((i) => (
              <IntegrationCard key={i.id} i={i} onChecked={state.reload} />
            ))}
          </div>
        )}
      </AsyncView>
      <RolesAndPermissions />
    </div>
  );
}
