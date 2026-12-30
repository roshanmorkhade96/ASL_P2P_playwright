import type { EventEmitter } from 'node:events';
import type { Express, Request, Response } from 'express';
import type { CollectorStatus, LiveUpdate } from '../../shared/types.ts';
import type { EventCollector } from '../agents/collector.ts';
import {
  agentCards,
  executionDetail,
  listExecutions,
  listWorkflows,
  timelineOf,
  workflowDetail,
  type GitStates,
} from '../agents/queries.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, pathId, q, qDate, qEnum, qInt } from '../http.ts';
import { pathStates } from '../repo/git.ts';

const EXEC_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled', 'unknown'] as const;
const WF_STATUSES = ['running', 'waiting_approval', 'waiting_user', 'ended', 'unknown'] as const;
const HEARTBEAT_MS = 20_000;

export interface AgentRouteDeps {
  db: Db;
  root: string;
  collector: EventCollector;
  collectorStatus: () => CollectorStatus;
  /** Run-history events (Phase 4), sent on the same stream as event "runs". */
  runEvents?: EventEmitter<{
    runs: [{ kind: string; at: string; id: string }];
    lifecycle: [{ kind: string; at: string; reqId: string }];
    manual: [{ kind: string; at: string }];
    notifications: [{ kind: string; at: string; created: number }];
    agents: [{ kind: string; at: string; id: string; reqId: string }];
  }>;
}

export function agentRoutes(app: Express, deps: AgentRouteDeps) {
  const { db } = deps;
  const gitStates: GitStates = (paths) => pathStates(deps.root, paths);

  app.get('/api/agents', (_req, res) => {
    res.json({ cards: agentCards(db), collector: deps.collectorStatus() });
  });

  app.get('/api/agents/executions', (req, res) => {
    res.json(
      listExecutions(db, {
        agent: q(req, 'agent', 120),
        status: qEnum(req, 'status', EXEC_STATUSES),
        workflowId: q(req, 'workflow', 200),
        from: qDate(req, 'from'),
        to: qDate(req, 'to', true),
        limit: qInt(req, 'limit', 200, 1, 1000),
      }),
    );
  });

  app.get(
    '/api/agents/executions/:executionId',
    asyncRoute(async (req, res) => {
      const detail = await executionDetail(db, pathId(req.params.executionId, 'execution ID'), gitStates);
      if (!detail) throw new HttpError(404, 'execution not found');
      res.json(detail);
    }),
  );

  /** Raw (sanitized) events, newest first, for troubleshooting and the timeline. */
  app.get('/api/agents/events', (req, res) => {
    const workflow = q(req, 'workflow', 200);
    const since = qInt(req, 'since', 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = qInt(req, 'limit', 200, 1, 2000);
    if (workflow) return res.json(timelineOf(db, workflow).filter((e) => e.seq > since));
    res.json(
      db
        .prepare(
          `SELECT seq, event_id, ts, received_at, session_id, workflow_id, execution_id, agent_type, hook_event, tool_name,
             event_type, status, duration_ms, input_summary, artifact_path, error_message, git_commit_sha, pull_request_url
           FROM agent_event WHERE seq > ? ORDER BY seq DESC LIMIT ?`,
        )
        .all(since, limit),
    );
  });

  app.get('/api/agents/:agentId', (req, res) => {
    const name = pathId(req.params.agentId, 'agent');
    const card = agentCards(db).find((c) => c.name === name);
    if (!card) throw new HttpError(404, 'unknown agent');
    res.json({ card, executions: listExecutions(db, { agent: name, limit: 100 }) });
  });

  app.get('/api/workflows', (req, res) => {
    res.json(
      listWorkflows(db, {
        jira: q(req, 'jira', 40),
        agent: q(req, 'agent', 120),
        status: qEnum(req, 'status', WF_STATUSES),
        branch: q(req, 'branch', 200),
        executionId: q(req, 'execution', 200),
        from: qDate(req, 'from'),
        to: qDate(req, 'to', true),
        limit: qInt(req, 'limit', 200, 1, 1000),
      }),
    );
  });

  app.get(
    '/api/workflows/:workflowId',
    asyncRoute(async (req, res) => {
      const detail = await workflowDetail(db, pathId(req.params.workflowId, 'workflow ID'), gitStates);
      if (!detail) throw new HttpError(404, 'workflow not found');
      res.json(detail);
    }),
  );

  /**
   * Server-Sent Events. One "update" per ingest that added events (id = highest event seq), a "hello" on connect,
   * and a comment heartbeat. A client reconnecting with Last-Event-ID gets one catch-up update if it missed events.
   */
  app.get('/api/events/stream', (req: Request, res: Response) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event: string, data: unknown, id?: number) => {
      res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const maxSeq = () => (db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM agent_event').get() as { s: number }).s;
    const current = maxSeq();
    res.write('retry: 3000\n\n');
    send('hello', { seq: current, at: new Date().toISOString(), collector: deps.collectorStatus() }, current);

    const lastId = Number(req.headers['last-event-id'] ?? q(req, 'lastEventId', 20) ?? NaN);
    if (Number.isInteger(lastId) && lastId < current) {
      const missed = db
        .prepare('SELECT DISTINCT session_id, event_type FROM agent_event WHERE seq > ?')
        .all(lastId) as { session_id: string; event_type: string }[];
      const update: LiveUpdate = {
        seq: current,
        sessions: [...new Set(missed.map((m) => m.session_id))],
        eventTypes: [...new Set(missed.map((m) => m.event_type))],
        at: new Date().toISOString(),
      };
      send('update', update, current);
    }

    const onUpdate = (u: LiveUpdate) => send('update', u, u.seq);
    deps.collector.on('update', onUpdate);
    const onRuns = (r: { kind: string; at: string; id: string }) => send('runs', r);
    deps.runEvents?.on('runs', onRuns);
    const onLifecycle = (l: { kind: string; at: string; reqId: string }) => send('lifecycle', l);
    deps.runEvents?.on('lifecycle', onLifecycle);
    const onManual = (m: { kind: string; at: string }) => send('manual', m);
    deps.runEvents?.on('manual', onManual);
    const onNotifications = (n: { kind: string; at: string; created: number }) => send('notifications', n);
    deps.runEvents?.on('notifications', onNotifications);
    const onAgents = (a: { kind: string; at: string; id: string; reqId: string }) => send('agents', a);
    deps.runEvents?.on('agents', onAgents);
    const beat = setInterval(() => res.write(`: heartbeat ${new Date().toISOString()}\n\n`), HEARTBEAT_MS);
    req.on('close', () => {
      clearInterval(beat);
      deps.collector.off('update', onUpdate);
      deps.runEvents?.off('runs', onRuns);
      deps.runEvents?.off('lifecycle', onLifecycle);
      deps.runEvents?.off('manual', onManual);
      deps.runEvents?.off('notifications', onNotifications);
      deps.runEvents?.off('agents', onAgents);
    });
  });
}
