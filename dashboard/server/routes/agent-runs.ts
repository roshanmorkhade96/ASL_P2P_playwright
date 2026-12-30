import type { Express } from 'express';
import type { AgentProposalsView, RequirementAgentCommands } from '../../shared/types.ts';
import { allEligibility, REQ_ID } from '../agent-runs/commands.ts';
import type { AgentRunManager } from '../agent-runs/manager.ts';
import { decideProposal, listProposals, RUN_ID } from '../agent-runs/proposals.ts';
import { requirePermission } from '../auth/users.ts';
import type { Db } from '../db/index.ts';
import { asyncRoute, HttpError, pathId, q, qInt } from '../http.ts';
import { syncRequirement } from '../lifecycle/sync.ts';

export interface AgentRunRouteDeps {
  db: Db;
  root: string;
  manager: AgentRunManager;
  /** A proposal was decided: tell the pages that show the requirement. */
  notify?: (reqId: string, kind: string) => void;
}

const reqIdParam = (v: unknown) => {
  const id = typeof v === 'string' ? v : '';
  if (!REQ_ID.test(id)) throw new HttpError(400, 'invalid requirement ID');
  return id;
};

const STATUSES = new Set(['pending', 'approved', 'applied', 'rejected', 'changes_requested', 'invalid']);

export function agentRunRoutes(app: Express, deps: AgentRunRouteDeps) {
  const { db, root, manager } = deps;

  app.get('/api/agent-runs', (req, res) => {
    const reqId = q(req, 'reqId', 20);
    if (reqId && !REQ_ID.test(reqId)) throw new HttpError(400, 'invalid requirement ID');
    res.json({
      state: manager.state(),
      canStart: !!req.perms?.has('agents.start'),
      runs: manager.list({ reqId: reqId ?? undefined, limit: qInt(req, 'limit', 100, 1, 500) }),
    });
  });

  app.get('/api/agent-runs/:agentRunId', (req, res) => {
    const id = pathId(req.params.agentRunId, 'agent run ID');
    if (!RUN_ID.test(id)) throw new HttpError(400, 'invalid agent run ID');
    const info = manager.info(id);
    if (!info) throw new HttpError(404, 'agent run not found');
    res.json(info);
  });

  /** What may start for this requirement now, and why not. */
  app.get('/api/requirements/:reqId/agent-commands', (req, res) => {
    const reqId = reqIdParam(req.params.reqId);
    const body: RequirementAgentCommands = {
      reqId,
      state: manager.state(),
      canStart: !!req.perms?.has('agents.start'),
      commands: allEligibility(db, root, reqId),
      runs: manager.list({ reqId, limit: 20 }),
    };
    res.json(body);
  });

  // Starting and stopping always needs a signed-in person with agents.start, also before other accounts exist.
  app.post(
    '/api/agent-runs',
    asyncRoute(async (req, res) => {
      const user = requirePermission(req, 'agents.start', db);
      const info = await manager.start(user, (req.body ?? {}) as Record<string, unknown>);
      res.status(202).json(info);
    }),
  );

  app.post('/api/agent-runs/:agentRunId/cancel', (req, res) => {
    const user = requirePermission(req, 'agents.start', db);
    const id = pathId(req.params.agentRunId, 'agent run ID');
    res.json(manager.cancel(user, id));
  });

  // --- proposals: what the generator and healer hand to people --------------------------------------------------------
  app.get('/api/agent-proposals', (req, res) => {
    const reqId = q(req, 'reqId', 20);
    if (reqId && !REQ_ID.test(reqId)) throw new HttpError(400, 'invalid requirement ID');
    const agentRunId = q(req, 'agentRunId', 60);
    if (agentRunId && !RUN_ID.test(agentRunId)) throw new HttpError(400, 'invalid agent run ID');
    const status = q(req, 'status', 20);
    if (status && !STATUSES.has(status)) throw new HttpError(400, 'invalid status');
    const body: AgentProposalsView = {
      proposals: listProposals(db, root, {
        reqId: reqId ?? undefined,
        agentRunId: agentRunId ?? undefined,
        status: status ?? undefined,
        limit: qInt(req, 'limit', 200, 1, 500),
      }),
      canDecide: !!req.perms?.has('code.review'),
    };
    res.json(body);
  });

  // A person decides one proposal, naming the content they reviewed. Approving an edit or case status applies it.
  app.post('/api/agent-proposals/:id/decision', (req, res) => {
    const user = requirePermission(req, 'code.review', db);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'invalid proposal');
    const p = decideProposal(db, root, user, id, (req.body ?? {}) as Record<string, unknown>);
    syncRequirement(db, root, p.reqId);
    deps.notify?.(p.reqId, 'agent-proposal');
    res.json(p);
  });
}
