// The real hook (.claude/hooks/agent-events.mjs), run the way Claude Code runs it: JSON on stdin, a separate process.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { tempRepo } from './helpers.ts';

const HOOK = path.resolve(import.meta.dirname, '../../.claude/hooks/agent-events.mjs');
const ENV_SECRET = 'jira-secret-from-dotenv-1234567';
const PROC_SECRET = 'webhook-secret-from-process-env-98765';
const GH_TOKEN = `ghp_${'a'.repeat(36)}`;
const SESSION = 'sess-1';

let roots: string[] = [];
afterEach(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
  roots = [];
});

function setup() {
  const root = tempRepo({
    '.env': `JIRA_API_TOKEN=${ENV_SECRET}\nBASE_URL=https://example.test\n`,
    '.git/HEAD': 'ref: refs/heads/feat/x\n',
  });
  roots.push(root);
  const spool = path.join(root, '.dashboard', 'events');
  const run = (input: unknown, env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [HOOK], {
      input: typeof input === 'string' ? input : JSON.stringify(input),
      env: {
        ...process.env,
        QA_DASHBOARD_ROOT: root,
        QA_DASHBOARD_SPOOL: spool,
        TEAMS_WEBHOOK_URL: PROC_SECRET,
        ...env,
      },
      encoding: 'utf8',
      timeout: 10_000,
    });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const records = (): Record<string, unknown>[] => {
    if (!fs.existsSync(spool)) return [];
    return fs
      .readdirSync(spool)
      .filter((f) => f.endsWith('.jsonl'))
      .flatMap((f) => fs.readFileSync(path.join(spool, f), 'utf8').split('\n').filter(Boolean))
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  const rawSpool = () =>
    fs.existsSync(spool)
      ? fs
          .readdirSync(spool)
          .map((f) => fs.readFileSync(path.join(spool, f), 'utf8'))
          .join('\n')
      : '';
  return { root, spool, run, records, rawSpool };
}

const base = (hook: string, extra: Record<string, unknown> = {}) => ({
  session_id: SESSION,
  hook_event_name: hook,
  ...extra,
});

describe('agent event hook', () => {
  it('records a file write with a repo-relative path, prints nothing and exits 0', () => {
    const h = setup();
    const r = h.run(
      base('PostToolUse', {
        tool_name: 'Write',
        tool_use_id: 'tu1',
        tool_input: { file_path: path.join(h.root, 'tests', 'a.spec.ts'), content: 'secret body' },
        duration_ms: 12,
      }),
    );
    expect(r).toMatchObject({ code: 0, stdout: '', stderr: '' });
    const [rec] = h.records();
    expect(rec).toMatchObject({
      v: 1,
      hook: 'PostToolUse',
      session: SESSION,
      tool: 'Write',
      toolUseId: 'tu1',
      data: { path: 'tests/a.spec.ts', durationMs: 12 },
    });
    expect(h.rawSpool()).not.toContain('secret body'); // file content is never kept
  });

  it('records only the gated commands, never ordinary prompts', () => {
    const h = setup();
    h.run(base('UserPromptSubmit', { prompt: 'please fix the login test, my password is hunter22' }));
    h.run(base('UserPromptSubmit', { prompt: '/help' }));
    h.run(base('UserPromptSubmit', { prompt: '/new-requirement P2P-12' }));
    h.run(base('PreToolUse', { tool_name: 'Skill', tool_input: { skill: 'heal-tests', args: 'AUTH-02' } }));
    const recs = h.records();
    expect(recs).toHaveLength(2);
    expect(recs[0]).toMatchObject({
      hook: 'UserPromptSubmit',
      data: { command: '/new-requirement', jiraKey: 'P2P-12', via: 'prompt', branch: 'feat/x' },
    });
    expect(recs[1]).toMatchObject({
      hook: 'UserPromptSubmit',
      tool: 'Skill',
      data: { command: '/heal-tests', target: 'AUTH-02', via: 'skill' },
    });
    expect(h.rawSpool()).not.toContain('hunter22');
  });

  it('redacts secrets from .env, the environment and token patterns', () => {
    const h = setup();
    h.run(
      base('PreToolUse', {
        tool_name: 'AskUserQuestion',
        tool_use_id: 'q1',
        tool_input: {
          questions: [
            {
              header: 'Gate 1',
              question: `Approve these test cases? (${ENV_SECRET} ${PROC_SECRET} ${GH_TOKEN} token=abc123def)`,
              options: [{ label: 'Approve' }, { label: 'Changes' }],
            },
          ],
        },
      }),
    );
    h.run(
      base('PostToolUse', {
        tool_name: 'Bash',
        tool_use_id: 'b1',
        tool_input: { command: 'git commit -m "x"' },
        tool_response: { stdout: `[feat/x 1a2b3c4] x\nAuthorization: Bearer ${ENV_SECRET}` },
      }),
    );
    const raw = h.rawSpool();
    for (const s of [ENV_SECRET, PROC_SECRET, GH_TOKEN, 'abc123def']) expect(raw).not.toContain(s);
    const [q, commit] = h.records();
    expect(q).toMatchObject({ data: { questions: [{ header: 'Gate 1', options: ['Approve', 'Changes'] }] } });
    expect(commit).toMatchObject({ data: { kind: 'git-commit', sha: '1a2b3c4' } });
  });

  it('skips shell commands it does not classify, and test listing', () => {
    const h = setup();
    h.run(base('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls -la' } }));
    h.run(
      base('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npx playwright test --list --reporter=json' } }),
    );
    h.run(
      base('PostToolUse', {
        tool_name: 'Bash',
        tool_use_id: 'p1',
        tool_input: { command: 'npx playwright test tests/auth' },
        tool_response: { stdout: '  3 passed (12s)\n  1 failed\n  2 skipped\n' },
      }),
    );
    const recs = h.records();
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ data: { kind: 'playwright-test', passed: 3, failed: 1, skipped: 2 } });
  });

  it('keeps Playwright MCP calls short: no query strings, no typed text', () => {
    const h = setup();
    h.run(
      base('PreToolUse', {
        agent_id: 'a1',
        agent_type: 'playwright-test-planner',
        tool_name: 'mcp__playwright-test__browser_navigate',
        tool_input: { url: 'https://p2p.example/app?session=abc#x' },
      }),
    );
    h.run(
      base('PreToolUse', {
        agent_id: 'a1',
        agent_type: 'playwright-test-planner',
        tool_name: 'mcp__playwright-test__browser_type',
        tool_input: { element: 'Search box', text: 'typed-private-text' },
      }),
    );
    const [nav, type] = h.records();
    expect(nav).toMatchObject({
      agentId: 'a1',
      agentType: 'playwright-test-planner',
      data: { summary: 'https://p2p.example/app' },
    });
    expect(type).toMatchObject({ data: { summary: 'Search box' } });
    expect(h.rawSpool()).not.toContain('typed-private-text');
    expect(h.rawSpool()).not.toContain('session=abc');
  });

  it('records reads only inside subagents', () => {
    const h = setup();
    h.run(base('PostToolUse', { tool_name: 'Read', tool_input: { file_path: path.join(h.root, 'README.md') } }));
    h.run(
      base('PostToolUse', {
        agent_id: 'a2',
        agent_type: 'playwright-test-healer',
        tool_name: 'Read',
        tool_input: { file_path: path.join(h.root, 'src', 'x.ts') },
      }),
    );
    const recs = h.records();
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ agentId: 'a2', data: { path: 'src/x.ts' } });
  });

  it('writes an empty agent type (a forked subagent) as null', () => {
    const h = setup();
    h.run(base('SubagentStop', { agent_id: 'af1', agent_type: '' }));
    expect(h.records()[0]).toMatchObject({ hook: 'SubagentStop', agentId: 'af1', agentType: null });
  });

  it('marks a background agent launch', () => {
    const h = setup();
    h.run(
      base('PreToolUse', {
        tool_name: 'Agent',
        tool_use_id: 'ag1',
        tool_input: {
          subagent_type: 'playwright-test-healer',
          description: 'Diagnose AUTH-02',
          prompt: 'long private prompt',
          run_in_background: true,
        },
      }),
    );
    expect(h.records()[0]).toMatchObject({
      data: { subagentType: 'playwright-test-healer', description: 'Diagnose AUTH-02', background: true },
    });
    expect(h.rawSpool()).not.toContain('long private prompt');
  });

  it('exits 0 on garbage input and leaves a redacted trace, never stdout', () => {
    const h = setup();
    const r = h.run(`{not json ${ENV_SECRET}`);
    expect(r).toMatchObject({ code: 0, stdout: '' });
    expect(h.records()).toHaveLength(0);
    const log = fs.readFileSync(path.join(h.spool, 'hook-errors.log'), 'utf8');
    expect(log).toMatch(/JSON/);
    expect(log).not.toContain(ENV_SECRET);
  });

  it('ignores unknown hooks and input without a session', () => {
    const h = setup();
    expect(h.run({ hook_event_name: 'PostToolUse', tool_name: 'Write' }).code).toBe(0);
    expect(h.run(base('Notification', { message: 'x' })).code).toBe(0);
    expect(h.records()).toHaveLength(0);
  });

  it('records nothing when switched off', () => {
    const h = setup();
    const r = h.run(base('UserPromptSubmit', { prompt: '/agentic-test login' }), { QA_DASHBOARD_EVENTS: 'off' });
    expect(r.code).toBe(0);
    expect(fs.existsSync(h.spool)).toBe(false);
  });

  it('sums subagent tokens from the transcript, once per message', () => {
    const h = setup();
    const transcript = path.join(h.root, 't.jsonl');
    const msg = (id: string, input: number, output: number) =>
      JSON.stringify({
        message: {
          id,
          model: 'claude-x',
          usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 5 },
        },
      });
    fs.writeFileSync(transcript, [msg('m1', 10, 1), msg('m1', 10, 1), msg('m2', 20, 2), 'garbage'].join('\n'));
    h.run(
      base('SubagentStop', {
        agent_id: 'a3',
        agent_type: 'test-case-writer',
        agent_transcript_path: transcript,
        last_assistant_message: 'private answer',
      }),
    );
    const [rec] = h.records();
    expect(rec).toMatchObject({
      data: { usage: { input: 30, output: 3, cacheRead: 10, messages: 2, model: 'claude-x' } },
    });
    expect(h.rawSpool()).not.toContain('private answer');
  });
});
