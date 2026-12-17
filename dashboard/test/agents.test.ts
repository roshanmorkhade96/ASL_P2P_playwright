// Spool → SQLite → projections → queries, with records shaped exactly like the hook writes them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LiveUpdate } from '../shared/types.ts';
import { EventCollector } from '../server/agents/collector.ts';
import { gateOf } from '../server/agents/projector.ts';
import {
  agentCards,
  agentMetrics,
  EXECUTION_STALE_MS,
  listExecutions,
  listWorkflows,
  timelineOf,
  workflowDetail,
  type GitStates,
} from '../server/agents/queries.ts';
import { openDb } from '../server/db/index.ts';

const T0 = Date.parse('2026-12-16T10:00:00.000Z');
const noGit: GitStates = (paths) => Promise.resolve(new Map(paths.map((p) => [p, 'untracked' as const])));

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function setup() {
  const spool = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-spool-'));
  dirs.push(spool);
  const { db } = openDb(':memory:');
  const collector = new EventCollector(db, spool);
  let tick = 0;
  /** One hook record at T0 + n seconds (or the given offset). */
  const rec = (hook: string, extra: Record<string, unknown> = {}, at?: number) => ({
    v: 1,
    id: crypto.randomUUID(),
    ts: new Date(T0 + (at ?? tick++) * 1000).toISOString(),
    hook,
    session: 's1',
    agentId: null,
    agentType: null,
    ...extra,
  });
  const write = (records: unknown[], file = '2026-12-16.jsonl') =>
    fs.appendFileSync(
      path.join(spool, file),
      records.map((r) => `${typeof r === 'string' ? r : JSON.stringify(r)}\n`).join(''),
    );
  return { db, spool, collector, rec, write };
}

const inAgent = (agentId: string, agentType: string) => ({ agentId, agentType });

/** A /new-requirement run: writer subagent with a retried tool, a file, Gate 1 asked and answered, then the turn ends. */
function newRequirementRun(rec: ReturnType<typeof setup>['rec']) {
  const writer = inAgent('a1', 'test-case-writer');
  return [
    rec('SessionStart', { data: { source: 'startup', branch: 'feat/p2p-7' } }),
    rec('UserPromptSubmit', {
      data: { command: '/new-requirement', jiraKey: 'P2P-7', via: 'prompt', branch: 'feat/p2p-7' },
    }),
    rec('UserPromptSubmit', { tool: 'Skill', data: { command: '/new-requirement', jiraKey: 'P2P-7', via: 'skill' } }),
    rec('PreToolUse', {
      tool: 'Agent',
      toolUseId: 't1',
      data: { subagentType: 'test-case-writer', description: 'Write cases for P2P-7' },
    }),
    rec('SubagentStart', { ...writer, data: {} }),
    rec('PreToolUse', {
      ...writer,
      tool: 'mcp__playwright-test__browser_navigate',
      toolUseId: 'm1',
      data: { summary: 'https://app/login' },
    }),
    rec('PostToolUseFailure', {
      ...writer,
      tool: 'mcp__playwright-test__browser_navigate',
      toolUseId: 'm1',
      data: { error: 'timeout', durationMs: 900 },
    }),
    rec('PreToolUse', {
      ...writer,
      tool: 'mcp__playwright-test__browser_navigate',
      toolUseId: 'm2',
      data: { summary: 'https://app/login' },
    }),
    rec('PostToolUse', {
      ...writer,
      tool: 'mcp__playwright-test__browser_navigate',
      toolUseId: 'm2',
      data: { summary: 'https://app/login', durationMs: 300 },
    }),
    rec('PreToolUse', { ...writer, tool: 'Write', toolUseId: 'w1', data: { path: 'test-cases/p2p-7.md' } }),
    rec('PostToolUse', {
      ...writer,
      tool: 'Write',
      toolUseId: 'w1',
      data: { path: 'test-cases/p2p-7.md', durationMs: 5 },
    }),
    rec('SubagentStop', {
      ...writer,
      data: { usage: { input: 100, output: 20, cacheRead: 5, cacheCreation: 1, model: 'claude-x' } },
    }),
    rec('PostToolUse', { tool: 'Agent', toolUseId: 't1', data: { durationMs: 7000 } }),
    rec('PreToolUse', {
      tool: 'AskUserQuestion',
      toolUseId: 'q1',
      data: {
        questions: [
          {
            header: 'Gate 1',
            question: 'Approve these test cases?',
            options: ['Approve', 'Request changes'],
            multiSelect: false,
          },
        ],
      },
    }),
    rec('PostToolUse', {
      tool: 'AskUserQuestion',
      toolUseId: 'q1',
      data: { answers: { 'Approve these test cases?': 'Approve' } },
    }),
    rec('Stop', { data: {} }),
  ];
}

describe('event collector and projections', () => {
  it('builds one workflow with its agent run, tools, file and gate answer', async () => {
    const { db, collector, rec, write } = setup();
    write(newRequirementRun(rec));
    expect(collector.ingest()).toBe(16);

    const [wf, ...others] = listWorkflows(db, {}, T0 + 60_000);
    expect(others).toHaveLength(0); // the Skill start right after the prompt is the same run
    expect(wf).toMatchObject({
      command: '/new-requirement',
      jiraIssueId: 'P2P-7',
      branch: 'feat/p2p-7',
      status: 'waiting_user',
      executions: 1,
      approvalsPending: 0,
    });

    const [ex] = listExecutions(db, {}, T0 + 60_000);
    expect(ex).toMatchObject({
      agentName: 'test-case-writer',
      agentId: 'a1',
      status: 'completed',
      taskSummary: 'Write cases for P2P-7',
      toolCalls: 3,
      toolFailures: 1,
      retries: 1,
      inputTokens: 100,
      outputTokens: 20,
      model: 'claude-x',
      startedAt: new Date(T0 + 4000).toISOString(), // SubagentStart, not the queue time
      durationMs: 7000,
    });

    const d = (await workflowDetail(db, wf.workflowId, noGit, T0 + 60_000))!;
    expect(d.artifacts).toEqual([
      expect.objectContaining({
        path: 'test-cases/p2p-7.md',
        kind: 'test-case',
        executionId: ex.executionId,
        gitState: 'untracked',
      }),
    ]);
    expect(d.approvals).toEqual([
      expect.objectContaining({
        gate: 'Gate 1 · cases',
        decision: 'Approve',
        actor: 'user in the Claude Code session',
        options: ['Approve', 'Request changes'],
      }),
    ]);
    const stage = (name: RegExp) => d.stages.find((s) => name.test(s.stage));
    expect(stage(/writer/i)?.observed).toBe(true);
    expect(stage(/planner/i)?.observed).toBe(false);
    expect(stage(/commit/i)?.observed).toBe(false);
    expect(d.timeline.map((e) => e.eventType)).toContain('approval_completed');
    expect(timelineOf(db, wf.workflowId)).toHaveLength(16 - 1); // SessionStart came before the command
  });

  it('shows a waiting gate and counts it in the metrics', () => {
    const { db, collector, rec, write } = setup();
    write(newRequirementRun(rec).slice(0, 14)); // stop right after the question is asked
    collector.ingest();
    const [wf] = listWorkflows(db, {}, T0 + 60_000);
    expect(wf.status).toBe('waiting_approval');
    expect(wf.currentStage).toBe('Gate 1 · cases');
    expect(agentMetrics(db, T0 + 60_000)).toMatchObject({
      pendingApprovals: 1,
      executionsCompleted: 1,
      successRate: 100,
    });
  });

  it('ends running agents as unknown when the session ends, never as completed', () => {
    const { db, collector, rec, write } = setup();
    write([
      rec('PreToolUse', {
        tool: 'Agent',
        toolUseId: 't1',
        data: { subagentType: 'playwright-test-planner', description: 'Plan' },
      }),
      rec('SubagentStart', { ...inAgent('a1', 'playwright-test-planner'), data: {} }),
      rec('SessionEnd', { data: { reason: 'exit' } }),
    ]);
    collector.ingest();
    expect(listExecutions(db, {}, T0)[0]).toMatchObject({
      status: 'unknown',
      statusReason: 'session ended without a stop event',
    });
    expect(listWorkflows(db, {}, T0)[0]).toMatchObject({ status: 'ended', statusReason: 'session ended' });
  });

  it('records cancelled and failed agent calls with their error', () => {
    const { db, collector, rec, write } = setup();
    write([
      rec('PreToolUse', {
        tool: 'Agent',
        toolUseId: 't1',
        data: { subagentType: 'playwright-test-healer', description: 'Heal 1' },
      }),
      rec('PostToolUseFailure', {
        tool: 'Agent',
        toolUseId: 't1',
        data: { error: 'Interrupted by user', interrupt: true },
      }),
      rec('PreToolUse', {
        tool: 'Agent',
        toolUseId: 't2',
        data: { subagentType: 'playwright-test-healer', description: 'Heal 2' },
      }),
      rec('PostToolUseFailure', { tool: 'Agent', toolUseId: 't2', data: { error: 'agent crashed' } }),
    ]);
    collector.ingest();
    const byTask = Object.fromEntries(listExecutions(db, {}, T0).map((e) => [e.taskSummary, e]));
    expect(byTask['Heal 1']).toMatchObject({ status: 'cancelled' });
    expect(byTask['Heal 2']).toMatchObject({ status: 'failed', lastError: 'agent crashed' });
    expect(agentMetrics(db, T0)).toMatchObject({ executionsFailed: 1, successRate: 0 });
  });

  it('keeps a background agent running after its tool call returns', () => {
    const { db, collector, rec, write } = setup();
    write([
      rec('PreToolUse', {
        tool: 'Agent',
        toolUseId: 't1',
        data: { subagentType: 'playwright-test-healer', description: 'bg', background: true },
      }),
      rec('PostToolUse', { tool: 'Agent', toolUseId: 't1', data: { durationMs: 20 } }),
      rec('SubagentStart', { ...inAgent('a9', 'playwright-test-healer'), data: {} }),
    ]);
    collector.ingest();
    let [ex] = listExecutions(db, {}, T0);
    expect(ex).toMatchObject({ status: 'running', agentId: 'a9', taskSummary: 'bg' });
    write([rec('SubagentStop', { ...inAgent('a9', 'playwright-test-healer'), data: { usage: null } })]);
    collector.ingest();
    [ex] = listExecutions(db, {}, T0);
    expect(ex.status).toBe('completed');
  });

  it('reads a forked subagent, whose start and stop carry an empty agent type', () => {
    const { db, collector, rec, write } = setup();
    write([
      rec('PreToolUse', { tool: 'Agent', toolUseId: 'f1', data: { subagentType: 'fork', description: 'side task' } }),
      rec('SubagentStart', { agentId: 'af1', agentType: '', data: {} }),
      rec('SubagentStop', { agentId: 'af1', agentType: '', data: { usage: null } }, 5),
    ]);
    expect(collector.ingest()).toBe(3); // no line rejected
    const [ex] = listExecutions(db, {}, T0);
    expect(ex).toMatchObject({ agentName: 'fork', agentId: 'af1', status: 'completed', taskSummary: 'side task' });
  });

  it('places out-of-order events by their timestamp', () => {
    const { db, collector, rec, write } = setup();
    const a = inAgent('a1', 'playwright-test-generator');
    write([rec('SubagentStop', { ...a, data: {} }, 30), rec('SubagentStart', { ...a, data: {} }, 10)]);
    collector.ingest();
    expect(listExecutions(db, {}, T0)[0]).toMatchObject({ status: 'completed', durationMs: 20_000 });
  });

  it('attributes tool calls to the subagent that made them, even without its start event', () => {
    const { db, collector, rec, write } = setup();
    write([
      rec('PostToolUse', { tool: 'Write', toolUseId: 'w0', data: { path: 'README.md' } }), // main thread
      rec('PostToolUse', {
        ...inAgent('a5', 'playwright-test-generator'),
        tool: 'Write',
        toolUseId: 'w1',
        data: { path: 'tests/x.spec.ts' },
      }),
    ]);
    collector.ingest();
    const [ex] = listExecutions(db, {}, T0);
    expect(ex).toMatchObject({
      agentName: 'playwright-test-generator',
      status: 'running',
      statusReason: 'start event not recorded',
      toolCalls: 1,
    });
    const [wf] = listWorkflows(db, {}, T0);
    expect(wf.command).toBeNull(); // a session without a gated command
  });

  it('shows a long-silent running agent as unknown at read time', () => {
    const { db, collector, rec, write } = setup();
    write([rec('SubagentStart', { ...inAgent('a1', 'test-case-writer'), data: {} })]);
    collector.ingest();
    expect(listExecutions(db, {}, T0 + 60_000)[0].status).toBe('running');
    expect(listExecutions(db, {}, T0 + EXECUTION_STALE_MS + 5000)[0].status).toBe('unknown');
    expect(agentCards(db, T0 + 60_000).find((c) => c.name === 'test-case-writer')?.status).toBe('running');
    expect(agentCards(db, T0).find((c) => c.name === 'playwright-test-healer')?.status).toBe('not_observed');
  });

  it('a new command ends the previous workflow', () => {
    const { db, collector, rec, write } = setup();
    write([
      rec('UserPromptSubmit', { data: { command: '/agentic-test', target: 'login' } }),
      rec('UserPromptSubmit', { data: { command: '/heal-tests', target: 'AUTH-02' } }),
    ]);
    collector.ingest();
    const wfs = listWorkflows(db, {}, T0);
    expect(wfs.map((w) => [w.command, w.status])).toEqual(
      expect.arrayContaining([
        ['/agentic-test', 'ended'],
        ['/heal-tests', 'running'],
      ]),
    );
  });

  it('reads only whole lines, resumes from the stored offset, ignores duplicates and logs bad lines', () => {
    const { db, collector, rec, write, spool } = setup();
    const updates: LiveUpdate[] = [];
    collector.on('update', (u) => updates.push(u));
    const one = rec('SessionStart', { data: {} });
    const two = rec('Stop', { data: {} });
    fs.appendFileSync(
      path.join(spool, '2026-12-16.jsonl'),
      `${JSON.stringify(one)}\n${JSON.stringify(two).slice(0, 20)}`,
    );
    expect(collector.ingest()).toBe(1); // the half-written line waits
    fs.appendFileSync(path.join(spool, '2026-12-16.jsonl'), `${JSON.stringify(two).slice(20)}\n`);
    expect(collector.ingest()).toBe(1);

    write([one, '{broken', JSON.stringify({ v: 2, id: 'x' }), rec('NotAHook')]);
    fs.writeFileSync(path.join(spool, 'hook-errors.log'), 'ignored: not a spool file\n');
    expect(collector.ingest()).toBe(0); // duplicate id + three bad lines
    const errors = db.prepare('SELECT error FROM ingest_error ORDER BY error_id').all() as { error: string }[];
    expect(errors.map((e) => e.error)).toEqual([
      expect.stringMatching(/not valid JSON/),
      expect.stringMatching(/unsupported record version 2/),
      expect.stringMatching(/unknown hook "NotAHook"/),
    ]);

    // A restarted dashboard (new collector, same database) reads nothing twice.
    const again = new EventCollector(db, spool);
    expect(again.ingest()).toBe(0);
    expect((db.prepare('SELECT COUNT(*) AS n FROM agent_event').get() as { n: number }).n).toBe(2);
    expect(updates.map((u) => u.seq)).toEqual([1, 2]);
  });

  it('keeps seq increasing across days and files', () => {
    const { db, collector, rec, write } = setup();
    write([rec('SessionStart', { data: {} })], '2026-12-15.jsonl');
    write([rec('Stop', { data: {} })], '2026-12-16.jsonl');
    expect(collector.ingest()).toBe(2);
    const seqs = (db.prepare('SELECT seq FROM agent_event ORDER BY seq').all() as { seq: number }[]).map((r) => r.seq);
    expect(seqs).toEqual([1, 2]);
  });
});

describe('gate detection', () => {
  it('maps the wording of gated-automation.md to gates and nothing else', () => {
    expect(gateOf('Approve these test cases?', [])).toBe('Gate 1 · cases');
    expect(gateOf('Approve this automation plan?', [])).toBe('Gate 2 · plan');
    expect(gateOf('Accept these code changes?', [])).toBe('Gate 3 · code');
    expect(gateOf('Fix for AUTH-02', ['Apply', 'Skip'])).toBe('Gate 4 · fix');
    expect(gateOf('Open a pull request for P2P-7?', [])).toBe('Gate 5 · PR');
    expect(gateOf('Checks passed. Merge it into main?', [])).toBe('Gate 6 · merge');
    expect(gateOf('Which browser should I use?', ['Chromium', 'Firefox'])).toBeNull();
  });
});
