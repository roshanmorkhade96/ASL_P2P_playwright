// Read-only git access. Every call uses execFile with a fixed argument list: no shell, no user input
// in the command, and only commands that cannot change the repository (log, status, rev-parse, remote).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GitCommitRef } from '../../shared/types.ts';

const run = promisify(execFile);

async function git(root: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-c', 'core.quotepath=off', ...args], {
    cwd: root,
    timeout: 15_000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

/** https web URL of `origin`, with any embedded credentials removed; null if not a recognisable host URL. */
export function toWebUrl(remote: string): string | null {
  const r = remote.trim();
  const ssh = r.match(/^git@([\w.-]+):([\w.-]+\/[\w.-]+?)(?:\.git)?$/);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  try {
    const u = new URL(r);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `https://${u.host}${u.pathname.replace(/\.git$/, '')}`; // drops user:password@
  } catch {
    return null;
  }
}

export interface RepoState {
  available: boolean;
  error: string | null;
  branch: string | null;
  headSha: string | null;
  remoteUrl: string | null;
  dirty: string[]; // repo-relative paths with uncommitted changes (staged, unstaged or untracked)
}

export async function repoState(root: string): Promise<RepoState> {
  try {
    const [branch, head, status] = await Promise.all([
      git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
      git(root, ['rev-parse', 'HEAD']),
      git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']),
    ]);
    let remoteUrl: string | null = null;
    try {
      remoteUrl = toWebUrl(await git(root, ['remote', 'get-url', 'origin']));
    } catch {
      remoteUrl = null; // no origin remote
    }
    return {
      available: true,
      error: null,
      branch: branch.trim() || null,
      headSha: head.trim() || null,
      remoteUrl,
      dirty: parsePorcelainZ(status),
    };
  } catch (err) {
    return {
      available: false,
      error: (err as Error).message.split('\n')[0],
      branch: null,
      headSha: null,
      remoteUrl: null,
      dirty: [],
    };
  }
}

/** Branch and web URL only, without `git status`: for views that show the branch or link commits. */
export async function repoHead(root: string): Promise<{ branch: string | null; remoteUrl: string | null }> {
  const [branch, remote] = await Promise.all([
    git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    git(root, ['remote', 'get-url', 'origin']).catch(() => null),
  ]);
  return { branch: branch.trim() || null, remoteUrl: remote ? toWebUrl(remote) : null };
}

const SHARED_TTL_MS = 2000;
const shared = new Map<string, { at: number; value: Promise<RepoState> }>();

/**
 * repoState for read-only views (Overview, integrations, header badges): requests that arrive together share one set
 * of git calls, and the answer is reused for 2 seconds. Anything that stages, reviews or records a run calls repoState
 * itself, so it always reads git fresh.
 */
export function sharedRepoState(root: string, now = Date.now()): Promise<RepoState> {
  const hit = shared.get(root);
  if (hit && now - hit.at < SHARED_TTL_MS) return hit.value;
  const value = repoState(root);
  shared.set(root, { at: now, value });
  return value;
}

/** Paths from `git status --porcelain=v1 -z`; for renames both entries are reported, we keep the new path. */
export function parsePorcelainZ(out: string): string[] {
  const parts = out.split('\0').filter(Boolean);
  const paths: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    const code = entry.slice(0, 2);
    paths.push(entry.slice(3));
    if (code.includes('R') || code.includes('C')) i++; // skip the original path
  }
  return paths;
}

const SEP = '\x1f';
const FORMAT = ['%H', '%h', '%an', '%aI', '%s'].join(SEP);

function parseCommitLine(line: string, remoteUrl: string | null): GitCommitRef | null {
  const [sha, shortSha, author, date, subject] = line.split(SEP);
  if (!sha || !date) return null;
  return {
    sha,
    shortSha,
    author,
    date: new Date(date).toISOString(),
    subject: subject ?? '',
    url: remoteUrl ? `${remoteUrl}/commit/${sha}` : null,
  };
}

export async function recentCommits(root: string, limit: number, remoteUrl: string | null): Promise<GitCommitRef[]> {
  const n = Math.max(1, Math.min(200, Math.floor(limit)));
  const out = await git(root, ['log', `-n${n}`, `--format=${FORMAT}`]);
  return out
    .split('\n')
    .map((l) => parseCommitLine(l, remoteUrl))
    .filter((c): c is GitCommitRef => !!c);
}

/** Latest commit touching each file under `dir` (one `git log` call). Keys are repo-relative paths. */
export async function lastCommitPerFile(
  root: string,
  dir: string,
  remoteUrl: string | null,
): Promise<Map<string, GitCommitRef>> {
  const out = await git(root, ['log', `--format=\x1e${FORMAT}`, '--name-only', '--', dir]);
  const result = new Map<string, GitCommitRef>();
  for (const block of out.split('\x1e')) {
    const [header, ...files] = block.split('\n');
    const commit = parseCommitLine(header, remoteUrl);
    if (!commit) continue;
    for (const f of files.map((x) => x.trim()).filter(Boolean)) if (!result.has(f)) result.set(f, commit);
  }
  return result;
}

/** Per-path git state for the given repo-relative paths: committed | staged | modified | untracked | deleted | unknown. */
export async function pathStates(
  root: string,
  paths: string[],
): Promise<Map<string, 'committed' | 'staged' | 'modified' | 'untracked' | 'deleted' | 'unknown'>> {
  const result = new Map<string, 'committed' | 'staged' | 'modified' | 'untracked' | 'deleted' | 'unknown'>();
  const wanted = [...new Set(paths.filter((p) => p && !p.startsWith('<')))];
  if (!wanted.length) return result;
  try {
    const [status, tracked] = await Promise.all([
      git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', ...wanted]),
      git(root, ['ls-files', '-z', '--', ...wanted]),
    ]);
    const codes = new Map<string, string>();
    const parts = status.split('\0').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const code = parts[i].slice(0, 2);
      codes.set(parts[i].slice(3), code);
      if (code.includes('R') || code.includes('C')) i++;
    }
    const trackedSet = new Set(tracked.split('\0').filter(Boolean));
    for (const p of wanted) {
      const code = codes.get(p);
      if (code === '??') result.set(p, 'untracked');
      else if (code?.includes('D')) result.set(p, 'deleted');
      else if (code && code[1] !== ' ') result.set(p, 'modified');
      else if (code) result.set(p, 'staged');
      else result.set(p, trackedSet.has(p) ? 'committed' : 'unknown');
    }
  } catch {
    for (const p of wanted) result.set(p, 'unknown');
  }
  return result;
}
