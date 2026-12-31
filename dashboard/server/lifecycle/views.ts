// Read models for the requirement's analysis, plan, cases and timeline. Everything comes from the files, the event
// hook's records and the decisions people made; nothing is estimated.
import fs from 'node:fs';
import path from 'node:path';
import type {
  AnalysisView,
  CaseVersionText,
  CasesView,
  LinkedAgentRun,
  PlanVersionText,
  PlanView,
  TimelineStage,
} from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { decisionsOf } from './reviews.ts';
import { labelOf, stagesOf, type StageKey } from './stages.ts';
import { caseContent, findCaseBlock, PLAN_SECTIONS, planRel, readIfExists, repoFile, snapshotRel } from './files.ts';
import { requirementChangeSet } from '../automation/changeset.ts';
import {
  approvedPlanHash,
  caseSettled,
  commandFor,
  ingestCases,
  ingestPlan,
  linkedRuns,
  scopeLockInfo,
} from './sync.ts';

export function runsWithDetail(db: Db, reqId: string, command?: string): LinkedAgentRun[] {
  return linkedRuns(db, reqId, command).map((r) => ({
    ...r,
    executions: (
      db
        .prepare(
          `SELECT execution_id, agent_name, status, tool_calls, tool_failures, started_at, ended_at FROM agent_execution
           WHERE workflow_id = ? ORDER BY started_at`,
        )
        .all(r.workflowId) as {
        execution_id: string;
        agent_name: string;
        status: string;
        tool_calls: number;
        tool_failures: number;
        started_at: string | null;
        ended_at: string | null;
      }[]
    ).map((e) => ({
      executionId: e.execution_id,
      agentName: e.agent_name,
      status: e.status,
      toolCalls: e.tool_calls,
      toolFailures: e.tool_failures,
      startedAt: e.started_at,
      endedAt: e.ended_at,
    })),
    files: db
      .prepare('SELECT DISTINCT path, kind FROM artifact WHERE workflow_id = ? ORDER BY path')
      .all(r.workflowId) as { path: string; kind: string | null }[],
  }));
}

const stageStatus = (db: Db, reqId: string, key: StageKey) =>
  stagesOf(db, reqId).find((s) => s.stage_key === key)!.status;

export function analysisView(db: Db, root: string, reqId: string): AnalysisView {
  const r = db.prepare('SELECT current_version FROM requirement WHERE req_id = ?').get(reqId) as
    { current_version: number } | undefined;
  if (!r) throw new HttpError(404, 'requirement not found');
  return {
    reqId,
    version: r.current_version,
    stageStatus: stageStatus(db, reqId, 'analysis'),
    snapshotFile: snapshotRel(reqId),
    snapshotExists: fs.existsSync(path.join(root, snapshotRel(reqId))),
    decisions: decisionsOf(db, reqId, 'analysis'),
  };
}

export function planView(db: Db, root: string, reqId: string): PlanView {
  const at = new Date().toISOString();
  const plan = ingestPlan(db, root, reqId, at);
  const approvedHash = approvedPlanHash(db, reqId);
  const decisions = decisionsOf(db, reqId, 'plan');
  const versions = (
    db
      .prepare('SELECT version, content_hash, first_seen_at FROM plan_version WHERE req_id = ? ORDER BY version DESC')
      .all(reqId) as {
      version: number;
      content_hash: string;
      first_seen_at: string;
    }[]
  ).map((v) => ({
    version: v.version,
    contentHash: v.content_hash,
    firstSeenAt: v.first_seen_at,
    decisions: decisions.filter((d) => d.version === v.version).map((d) => `${d.decision} by ${d.by}`),
  }));
  return {
    reqId,
    file: planRel(reqId),
    exists: !!plan,
    command: `/plan-requirement ${reqId}`,
    status: plan?.parsed.status ?? null,
    approved: plan?.parsed.approved ?? null,
    version: plan?.version ?? null,
    contentHash: plan?.hash ?? null,
    text: plan?.text ?? null,
    sections: plan?.parsed.sections ?? PLAN_SECTIONS.map((name) => ({ name, present: false, items: 0 })),
    scenarios: plan?.parsed.scenarios ?? 0,
    reviewHistory: plan?.parsed.reviewHistory ?? [],
    approvedHash,
    approvedVersion: approvedHash ? (versions.find((v) => v.contentHash === approvedHash)?.version ?? null) : null,
    changedAfterApproval: !!approvedHash && !!plan && plan.hash !== approvedHash,
    versions,
    runs: runsWithDetail(db, reqId, '/plan-requirement'),
    decisions,
  };
}

export function planVersionText(db: Db, reqId: string, version: number): PlanVersionText | null {
  const v = db.prepare('SELECT * FROM plan_version WHERE req_id = ? AND version = ?').get(reqId, version) as
    { version: number; content_hash: string; content: string; first_seen_at: string } | undefined;
  return v
    ? { version: v.version, contentHash: v.content_hash, content: v.content, firstSeenAt: v.first_seen_at }
    : null;
}

export function casesView(db: Db, root: string, reqId: string): CasesView {
  const cases = ingestCases(db, root, reqId, new Date().toISOString()).map((c) => {
    const text = readIfExists(repoFile(root, c.file));
    const block = text ? findCaseBlock(text, c.id) : null;
    return {
      id: c.id,
      title: c.title,
      status: c.status,
      priority: c.priority,
      criticality: c.criticality,
      file: c.file,
      version: c.version,
      contentHash: c.hash,
      approvedHash: c.approvedHash,
      changedAfterApproval: c.changedAfterApproval,
      settled: caseSettled(c),
      content: block ? caseContent(block.lines) : '',
      lastDecision: c.lastDecision,
    };
  });
  const rejected = cases.filter((c) => c.status === 'Deprecated').length;
  const approved = cases.filter((c) => c.settled && c.status !== 'Deprecated').length;
  return {
    reqId,
    command: `/write-cases ${reqId}`,
    stageStatus: stageStatus(db, reqId, 'case_approval'),
    cases,
    counts: {
      total: cases.length,
      approved,
      rejected,
      open: cases.length - approved - rejected,
      changedAfterApproval: cases.filter((c) => c.changedAfterApproval).length,
    },
    runs: runsWithDetail(db, reqId, '/write-cases'),
    decisions: decisionsOf(db, reqId, 'case'),
    scopeLock: scopeLockInfo(db, reqId),
  };
}

export function caseVersions(db: Db, reqId: string, caseId: string): CaseVersionText[] {
  return (
    db
      .prepare('SELECT * FROM case_version WHERE req_id = ? AND case_id = ? ORDER BY version DESC')
      .all(reqId, caseId) as {
      case_id: string;
      version: number;
      content_hash: string;
      content: string;
      first_seen_at: string;
    }[]
  ).map((v) => ({
    caseId: v.case_id,
    version: v.version,
    contentHash: v.content_hash,
    content: v.content,
    firstSeenAt: v.first_seen_at,
  }));
}

/** Decisions that belong to each stage. */
const DECISION_STAGE: Record<string, StageKey> = { analysis: 'analysis', plan: 'plan_approval', case: 'case_approval' };

export function timeline(db: Db, root: string, reqId: string): TimelineStage[] {
  const decisions = decisionsOf(db, reqId);
  const caseFiles = [
    ...new Set(
      (
        db.prepare('SELECT DISTINCT file_path FROM case_version WHERE req_id = ?').all(reqId) as { file_path: string }[]
      ).map((r) => r.file_path),
    ),
  ];
  let code: string[] | undefined;
  const artifactsFor = (key: StageKey): string[] => {
    const exists = (rel: string) => fs.existsSync(path.join(root, rel));
    if (key === 'analysis') return exists(snapshotRel(reqId)) ? [snapshotRel(reqId)] : [];
    if (key === 'planning' || key === 'plan_approval') return exists(planRel(reqId)) ? [planRel(reqId)] : [];
    if (key === 'case_generation' || key === 'case_approval') return caseFiles;
    if (key === 'automation' || key === 'code_review' || key === 'quality') {
      code ??= requirementChangeSet(db, root, reqId).map((f) => f.path);
      return code;
    }
    return [];
  };
  return stagesOf(db, reqId).map((s) => {
    const cmd = commandFor[s.stage_key];
    return {
      key: s.stage_key,
      ordinal: s.ordinal,
      label: labelOf(s.stage_key),
      status: s.status,
      ownerKind: s.owner_kind as 'human' | 'agent' | 'system',
      owner: s.owner,
      startedAt: s.started_at,
      completedAt: s.completed_at,
      note: s.note,
      runs: cmd ? runsWithDetail(db, reqId, cmd) : [],
      decisions: decisions.filter((d) => DECISION_STAGE[d.kind] === s.stage_key),
      artifacts: artifactsFor(s.stage_key),
    };
  });
}
