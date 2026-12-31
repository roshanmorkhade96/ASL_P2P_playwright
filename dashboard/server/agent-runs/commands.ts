// The fixed agent commands the dashboard may start, and when each one may start for a requirement.
//
// Nothing here is free text: a command is one of four names, the argument is a REQ-ID that exists, and each command
// may only run when the lifecycle says its stage is next and the human approval before it was given. The rules mirror
// the checks the commands themselves make (.claude/commands/*.md), so a run the dashboard starts is never one the
// command would refuse.
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { parsePlan, planRel, readIfExists, snapshotRel } from '../lifecycle/files.ts';
import { stagesOf, type StageKey, type StageStatus } from '../lifecycle/stages.ts';
import { approvedPlanHash, caseSettled, casesApprovedAfterPlan, ingestCases } from '../lifecycle/sync.ts';
import { requirementChangeSet, toReview } from '../automation/changeset.ts';
import { proposalSummary, type PlanState } from './proposal-state.ts';

export type Phase = 'plan' | 'build' | 'heal';

export const AGENT_COMMANDS = ['/plan-requirement', '/write-cases', '/automate-requirement', '/heal-tests'] as const;
export type AgentCommand = (typeof AGENT_COMMANDS)[number];
export const isAgentCommand = (v: unknown): v is AgentCommand =>
  typeof v === 'string' && (AGENT_COMMANDS as readonly string[]).includes(v);

export const REQ_ID = /^REQ-\d{4}-\d{3,6}$/;

export interface CommandInfo {
  label: string;
  agent: string;
  stage: StageKey;
  /** What the run may write. Shown to the person before they confirm. */
  writes: string;
  /** Started from the dashboard? (A switch kept so a command can be taken out again without removing its code.) */
  enabled: boolean;
}

export const COMMANDS: Record<AgentCommand, CommandInfo> = {
  '/plan-requirement': {
    label: 'Planner',
    agent: 'playwright-test-planner',
    stage: 'planning',
    writes: 'test-plans/<REQ-ID>.md (Status Draft)',
    enabled: true,
  },
  '/write-cases': {
    label: 'Test case writer',
    agent: 'test-case-writer',
    stage: 'case_generation',
    writes: 'Draft or Needs-update cases under test-cases/',
    enabled: true,
  },
  '/automate-requirement': {
    label: 'Generator',
    agent: 'playwright-test-generator',
    stage: 'automation',
    writes: 'step 1: an automation plan for review; step 2: specs under tests/ and new page-object code under src/',
    enabled: true,
  },
  '/heal-tests': {
    label: 'Healer',
    agent: 'playwright-test-healer',
    stage: 'automation',
    writes: 'nothing: it proposes each fix for review here',
    enabled: true,
  },
};

/** What a run of each step may write, shown before it starts. */
const PHASE_WRITES: Record<Phase, string> = {
  plan: 'one automation plan proposal for a person to review here (no code)',
  build:
    'new or changed specs under tests/ and new page-object code under src/ (reviewed in Code Changes & Review); changed existing locators, fixes and marking cases Automated only as proposals',
  heal: 'nothing in the repository: each fix is a proposal for a person to approve here',
};

export interface Eligibility {
  command: AgentCommand;
  label: string;
  stage: StageKey;
  stageStatus: StageStatus | null;
  writes: string;
  enabled: boolean;
  /** May start now (ignoring who asks: permissions are checked per request). */
  allowed: boolean;
  /** Why not, in plain words; empty when allowed. */
  reasons: string[];
  /** Things the person should know before confirming. */
  warnings: string[];
  /** For the generator and healer: which step a run started now would be. */
  phase: Phase | null;
  phaseLabel: string | null;
  /** The generator's latest automation plan proposal, if any. */
  plan: PlanState | null;
  /** Proposals of earlier runs of this command still waiting for a decision. */
  pendingProposals: number;
}

const DONE = new Set<StageStatus>(['completed', 'skipped']);

/** Whether `command` may start for `reqId` now, and why not. Reads the files and the lifecycle; changes nothing else. */
/**
 * Approved case IDs whose scenario ID (the S-NN in the case title) does not appear in the approved plan file.
 * Used to block /automate-requirement Start when the plan is out of date for cases approved after planning.
 * Returns the case IDs (e.g. ["RAISE-01", "RAISE-02"]), newest-plan-first order.
 */
export function casesMissingFromApprovedPlan(db: Db, root: string, reqId: string): string[] {
  const planText = readIfExists(path.join(root, planRel(reqId)));
  if (!planText) return [];
  const parsed = parsePlan(planText);
  if (parsed.status !== 'Approved') return [];
  const planSIds = new Set(Array.from(planText.matchAll(/\|\s*(S-\d{1,4})\s*\|/g), (m) => m[1].toUpperCase()));
  if (!planSIds.size) return [];
  const cases = ingestCases(db, root, reqId, new Date().toISOString());
  const approved = cases.filter((c) => (c.status === 'Approved' || c.status === 'Automated') && caseSettled(c));
  const missing: string[] = [];
  for (const c of approved) {
    const match = c.title.match(/\((S-\d{1,4})\)\s*$/i);
    const sid = match?.[1]?.toUpperCase();
    if (!sid) continue; // no scenario ID in title: can't tell, assume covered
    if (!planSIds.has(sid)) missing.push(c.id);
  }
  return missing;
}

export function eligibility(db: Db, root: string, reqId: string, command: AgentCommand): Eligibility {
  const info = COMMANDS[command];
  const reasons: string[] = [];
  const warnings: string[] = [];
  const req = db.prepare('SELECT state FROM requirement WHERE req_id = ?').get(reqId) as { state: string } | undefined;
  if (!req) throw new HttpError(404, `requirement ${reqId} not found`);
  const stages = stagesOf(db, reqId);
  const st = (k: StageKey) => stages.find((s) => s.stage_key === k)?.status ?? null;
  const done = (k: StageKey) => DONE.has(st(k) as StageStatus);

  if (!info.enabled) reasons.push(`${command} is not started from the dashboard: run it in Claude Code.`);
  if (req.state !== 'active') reasons.push(`${reqId} is ${req.state}: resume it first.`);

  if (command === '/plan-requirement') {
    if (!done('analysis')) reasons.push('The requirement analysis is not approved yet (Analysis tab).');
    else if (!fs.existsSync(path.join(root, snapshotRel(reqId))))
      reasons.push(`${snapshotRel(reqId)} is missing: approve the analysis again to write it.`);
    const plan = readIfExists(path.join(root, planRel(reqId)));
    const status = plan ? parsePlan(plan).status : null;
    if (status === 'Approved') reasons.push('The plan is approved and locked: change it through a change request.');
    const s = st('planning');
    if (s === 'running') reasons.push('The planner is already running for this requirement.');
    else if (s && DONE.has(s) && status !== 'Approved')
      reasons.push(
        st('plan_approval') === 'waiting_approval'
          ? 'A plan is waiting for review. Approve it, reject it or request changes first.'
          : 'Planning is finished for this requirement.',
      );
    if (plan && (status === 'Changes requested' || status === 'Rejected'))
      warnings.push(`The planner rewrites ${planRel(reqId)} and applies the reviewer notes in its review history.`);
  }

  if (command === '/write-cases') {
    const plan = readIfExists(path.join(root, planRel(reqId)));
    const parsed = plan ? parsePlan(plan) : null;
    if (!done('plan_approval') || parsed?.status !== 'Approved')
      reasons.push('The test plan is not approved yet (Test plan tab).');
    else if (approvedPlanHash(db, reqId) !== parsed.hash)
      reasons.push('The plan file changed after it was approved: restore it, or send the plan back for review.');
    const cg = st('case_generation');
    const cases = done('plan_approval') ? ingestCases(db, root, reqId, new Date().toISOString()) : [];
    const sentBack = cases.filter((c) => !caseSettled(c) && c.lastDecision?.decision === 'request_changes');
    if (cg === 'running') reasons.push('The case writer is already running for this requirement.');
    else if (cg === 'blocked') reasons.push('Case generation is blocked: see the Timeline for why.');
    else if (cg && DONE.has(cg) && !sentBack.length)
      reasons.push(
        st('case_approval') === 'waiting_approval'
          ? 'Cases are waiting for review. Approve them, reject them or request changes first.'
          : 'Case generation is finished for this requirement.',
      );
    if (sentBack.length)
      warnings.push(
        `The case writer applies the requested changes on ${sentBack.map((c) => c.id).join(', ')} (they become Needs-update).`,
      );
  }

  let phase: Phase | null = null;
  let phaseLabel: string | null = null;
  let plan: PlanState | null = null;
  let pendingProposals = 0;

  if (command === '/automate-requirement') {
    const sum = proposalSummary(db, reqId);
    plan = sum.plan;
    pendingProposals = sum.pending.generator;
    phase = plan?.ready ? 'build' : 'plan';
    phaseLabel =
      phase === 'build' ? 'Step 2 of 2: build the approved automation plan' : 'Step 1 of 2: write the automation plan';
    if (!done('case_approval'))
      reasons.push(
        'The test cases are not all reviewed yet (Test cases tab). To proceed with the Approved ones only, lock the scope.',
      );
    // Plan-staleness detector (two checks, honest reason either way):
    //  (1) cases approved AFTER the latest plan approval — the plan's automation commitment pre-dates them;
    //  (2) approved cases whose scenario ID is not in the plan file at all.
    // Either way the generator will refuse (Gate 2), so Start is blocked with a clear message that tells the
    // user to replan.
    if (phase === 'build' && done('case_approval')) {
      const newer = casesApprovedAfterPlan(db, root, reqId);
      const missing = casesMissingFromApprovedPlan(db, root, reqId);
      const names = [...new Set([...newer, ...missing])].sort();
      if (names.length) {
        const list = names.slice(0, 8).join(', ') + (names.length > 8 ? ` and ${names.length - 8} more` : '');
        reasons.push(
          `The approved plan is out of date for ${names.length} Approved case(s): ${list}. ` +
            'Open the Test Plan tab and start a re-plan (Request changes + re-run the planner) before starting the generator.',
        );
      }
    }
    const a = st('automation');
    const openNotes = done('automation')
      ? toReview(requirementChangeSet(db, root, reqId)).filter(
          (f) => f.review === 'changes_requested' || f.review === 'rejected',
        )
      : [];
    if (a === 'running') reasons.push('The generator is already running for this requirement.');
    else if (plan?.status === 'pending')
      reasons.push('An automation plan is waiting for review: approve it, reject it or request changes first.');
    else if (pendingProposals)
      reasons.push(
        `${pendingProposals} proposal(s) from the last generator run still wait for a decision: decide them first.`,
      );
    else if (phase === 'plan' && a && DONE.has(a) && !openNotes.length)
      reasons.push('Automation is finished for this requirement.');
    if (phase === 'plan') {
      warnings.push(
        'The generator explores the app and writes its automation plan (Gate 2) for a person to approve here. It writes no code in this step.',
      );
      if (plan?.stale)
        warnings.push(
          'The automation plan approved earlier is out of date (a case changed after it was approved), so the generator plans again.',
        );
      if (plan && (plan.status === 'rejected' || plan.status === 'changes_requested'))
        warnings.push(
          `The last automation plan was ${plan.status === 'rejected' ? 'rejected' : 'sent back'}${plan.decidedBy ? ` by ${plan.decidedBy}` : ''}: the generator reads the note in the plan's review history.`,
        );
    } else {
      warnings.push(
        `Builds the automation plan ${plan!.decidedBy ?? 'a person'} approved${plan!.decidedAt ? ` on ${plan!.decidedAt.slice(0, 10)}` : ''}. It runs only the new or changed specs that do not create, submit or approve records (shared demo data).`,
        'Changes to existing locators, the healer’s fixes and marking cases Automated come back as proposals: nothing of that is applied until a person approves it here.',
      );
    }
  }

  if (command === '/heal-tests') {
    phase = 'heal';
    phaseLabel = 'Diagnose and propose fixes';
    pendingProposals = proposalSummary(db, reqId).pending.healer;
    if (!done('automation')) reasons.push('There are no automated tests for this requirement yet.');
    if (pendingProposals)
      reasons.push(
        `${pendingProposals} fix(es) proposed by the last healer run still wait for a decision: decide them first.`,
      );
    warnings.push(
      'Runs this requirement’s tests on Chromium against the shared demo app; a test that creates, submits or approves records changes what everyone sees.',
      'The healer changes no file: each fix comes back as a proposal (Gate 4), applied only when a person approves it here, and then reviewed in Code Changes & Review.',
    );
  }

  return {
    command,
    label: info.label,
    stage: info.stage,
    stageStatus: st(info.stage),
    writes: phase ? PHASE_WRITES[phase] : info.writes.replace('<REQ-ID>', reqId),
    enabled: info.enabled,
    allowed: reasons.length === 0,
    reasons,
    warnings,
    phase,
    phaseLabel,
    plan,
    pendingProposals,
  };
}

export const allEligibility = (db: Db, root: string, reqId: string) =>
  AGENT_COMMANDS.map((c) => eligibility(db, root, reqId, c));
