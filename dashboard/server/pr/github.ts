// Wraps the `gh` CLI for pull-request operations. Nothing here stores tokens or writes to the repository; `gh`
// uses whatever credentials the user already set up with `gh auth login`.
import { spawnSync } from 'node:child_process';

export interface GhStatus {
  ok: boolean;
  message: string;
}

export interface CreatedPr {
  prNumber: number | null;
  url: string;
}

export interface GhRunner {
  status(): GhStatus;
  createPr(opts: { cwd: string; base: string; head: string; title: string; body: string; draft?: boolean }): CreatedPr;
}

function run(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number } = {}) {
  return spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 30_000,
    shell: false,
  });
}

/** Default runner. Calls the real gh CLI; swap this out in tests. */
export const realGh: GhRunner = {
  status(): GhStatus {
    const r = run('gh', ['auth', 'status']);
    if (r.error && (r.error as NodeJS.ErrnoException).code === 'ENOENT')
      return {
        ok: false,
        message: 'gh CLI not found on PATH. Install from https://cli.github.com/ and run `gh auth login`.',
      };
    if (r.status === 0) return { ok: true, message: (r.stdout || r.stderr || '').trim() };
    return {
      ok: false,
      message: (r.stderr || r.stdout || 'gh auth status failed').trim() + ' Run `gh auth login` first.',
    };
  },
  createPr({ cwd, base, head, title, body, draft }) {
    const args = ['pr', 'create', '--base', base, '--head', head, '--title', title, '--body', body];
    if (draft) args.push('--draft');
    const r = run('gh', args, { cwd, timeoutMs: 60_000 });
    if (r.error && (r.error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new GhError(503, 'gh CLI is not available. Install it and run `gh auth login`.');
    }
    const out = (r.stdout || '').trim();
    const err = (r.stderr || '').trim();
    if (r.status !== 0) {
      // Repeat-open attempt: gh returns a specific message that we surface cleanly.
      if (/pull request.*already exists/i.test(err))
        throw new GhError(409, `A pull request from ${head} to ${base} is already open: ${err}`);
      throw new GhError(502, err || out || 'gh pr create failed');
    }
    const url = (out.match(/https?:\/\/\S+\/pull\/\d+/)?.[0] ?? out).trim();
    const prNumber = Number(url.match(/\/pull\/(\d+)/)?.[1] ?? NaN);
    return { prNumber: Number.isFinite(prNumber) ? prNumber : null, url };
  },
};

export class GhError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
