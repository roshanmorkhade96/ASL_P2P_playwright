// v2 Phase 9: defect traceability on the Traceability page. Defects are only what people recorded (a manual result or
// resolution, or a link from a failure or a case); Jira details come from the last Jira Refresh. The gaps say where
// the requirement → case → execution → defect chain is broken.
import { Bug } from 'lucide-react';
import type { DefectsView } from '@shared/types';
import { ResultBadge } from '../components/badges';
import { DefectRef } from '../components/DefectLinks';
import { AsyncView } from '../components/states';
import { Badge, Card, CardBody, CardHeader, Table, Td, Th } from '../components/ui/primitives';
import { useApi } from '../lib/api';
import { useManualReload, useRunsReload } from '../lib/live';
import { href } from '../lib/router';
import { formatDateTime } from '../lib/utils';
import { CATEGORY_LABEL } from './Failures';

const SOURCE_LABEL = {
  failure: 'Linked to a failure',
  case: 'Linked to a case',
  'manual-result': 'Manual result',
  'manual-resolution': 'Manual resolution',
} as const;

const caseLinks = (ids: string[], max = 12) =>
  ids.length ? (
    <span className="flex flex-wrap gap-1">
      {ids.slice(0, max).map((id) => (
        <a key={id} href={href('/cases', { id })} className="font-mono text-xs text-accent hover:underline">
          {id}
        </a>
      ))}
      {ids.length > max && <span className="text-xs text-ink-3">+{ids.length - max}</span>}
    </span>
  ) : (
    <span className="text-xs text-ink-3">—</span>
  );

export function DefectsSection() {
  const state = useApi<DefectsView>('/api/defects');
  useRunsReload(state.reload);
  useManualReload(state.reload);
  return (
    <AsyncView state={state}>
      {(d) => (
        <>
          <Card role="region" aria-label="Defects">
            <CardHeader
              title={
                <span className="flex items-center gap-1.5">
                  <Bug className="h-4 w-4" aria-hidden /> Defects ({d.defects.length})
                </span>
              }
              subtitle="Defects people recorded against failures, cases and manual results, with what they reach."
            />
            <CardBody>
              {d.defects.length === 0 ? (
                <p className="text-sm text-ink-2">
                  No defect recorded yet. Link one from a failure group (Failure Intelligence) or record it with a
                  manual result.
                </p>
              ) : (
                <Table aria-label="Defects and what they are linked to">
                  <thead>
                    <tr>
                      <Th>Defect</Th>
                      <Th>Jira</Th>
                      <Th>Recorded as</Th>
                      <Th>Cases</Th>
                      <Th>Requirements</Th>
                      <Th>Latest executions</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.defects.map((x) => (
                      <tr key={x.ref}>
                        <Td>
                          <DefectRef value={x.ref} url={x.url} />
                          <div className="text-[11px] text-ink-3">{formatDateTime(x.lastAt)}</div>
                        </Td>
                        <Td className="text-xs">
                          {x.jira ? (
                            <>
                              <Badge tone="neutral">{x.jira.status ?? 'unknown'}</Badge>{' '}
                              <span className="text-ink-2">{x.jira.summary}</span>
                            </>
                          ) : x.kind === 'jira' ? (
                            <span className="text-ink-3">not in the Jira cache</span>
                          ) : (
                            <span className="text-ink-3">—</span>
                          )}
                        </Td>
                        <Td className="text-xs">
                          <ul>
                            {x.sources.slice(0, 4).map((src, i) => (
                              <li key={i}>
                                {SOURCE_LABEL[src.kind]}
                                {src.failure && <> ({CATEGORY_LABEL[src.failure.category]})</>} · {src.by}
                              </li>
                            ))}
                          </ul>
                        </Td>
                        <Td>{caseLinks(x.cases)}</Td>
                        <Td className="text-xs">{x.requirements.join(', ') || '—'}</Td>
                        <Td>
                          <span className="flex flex-wrap gap-1">
                            {x.latest.slice(0, 6).map((l) => (
                              <a
                                key={`${l.caseId}|${l.project}`}
                                href={href('/runs', { run: l.runId })}
                                title={`${l.caseId} · ${l.project}${l.buildNo ? ` · build #${l.buildNo}` : ''}`}
                              >
                                <ResultBadge status={l.status} />
                              </a>
                            ))}
                            {x.latest.length === 0 && <span className="text-xs text-ink-3">not run</span>}
                          </span>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </CardBody>
          </Card>

          <Card role="region" aria-label="Defect and coverage gaps">
            <CardHeader
              title="Defect and coverage gaps"
              subtitle="Where the requirement → case → execution → defect chain is broken."
            />
            <CardBody>
              <dl className="grid gap-x-6 gap-y-4 text-sm md:grid-cols-3">
                <div>
                  <dt className="text-xs text-ink-2">
                    Still failing, no defect linked ({d.gaps.failuresWithoutDefect.length})
                  </dt>
                  <dd>
                    {d.gaps.failuresWithoutDefect.length ? (
                      <ul className="space-y-1 text-xs">
                        {d.gaps.failuresWithoutDefect.slice(0, 10).map((g) => (
                          <li key={g.signatureId}>
                            <a
                              className="text-accent hover:underline"
                              href={href('/failures', { q: g.caseIds[0] ?? null })}
                            >
                              {CATEGORY_LABEL[g.category]}
                            </a>{' '}
                            · {g.occurrences}× · {g.caseIds.join(', ') || 'no case ID'}
                            <div className="truncate font-mono text-[11px] text-ink-3">{g.message}</div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-xs text-ink-3">none</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-2">
                    Cases without a requirement ({d.gaps.casesWithoutRequirement.length})
                  </dt>
                  <dd>
                    {caseLinks(
                      d.gaps.casesWithoutRequirement.map((c) => c.caseId),
                      30,
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-2">
                    Requirements without approved coverage ({d.gaps.requirementsWithoutCoverage.length})
                  </dt>
                  <dd>
                    {d.gaps.requirementsWithoutCoverage.length ? (
                      <ul className="space-y-0.5 text-xs">
                        {d.gaps.requirementsWithoutCoverage.map((r) => (
                          <li key={r.id}>
                            {r.source === 'studio' ? (
                              <a
                                className="font-mono text-accent hover:underline"
                                href={href('/requirements', { id: r.id })}
                              >
                                {r.id}
                              </a>
                            ) : (
                              <span className="font-mono">{r.id}</span>
                            )}{' '}
                            {r.title} · {r.cases} case{r.cases === 1 ? '' : 's'}, none approved
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-xs text-ink-3">none</span>
                    )}
                  </dd>
                </div>
              </dl>
              <ul className="mt-3 space-y-0.5 text-xs text-ink-3">
                {d.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </>
      )}
    </AsyncView>
  );
}
