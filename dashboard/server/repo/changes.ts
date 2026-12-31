// Read-only git for Phase 5: commit history with changed files, branch status and diffs.
// Every command is a fixed argument list run without a shell; nothing here fetches, checks out or writes.
// Diffs always pass --no-ext-diff and --no-textconv, so a repository's git config cannot make them run
// an external program.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { BranchStatus, ChangeKind, CommitInfo, FileArea } from '../../shared/types.ts';

const run = promisify(execFile);

async function git(root: string, args: string[], maxBuffer = 16 * 1024 * 1024): Promise<string> {
  const { stdout } = await run('git', ['-c', 'core.quotepath=off', ...args], {
    cwd: root,
    timeout: 20_000,
    maxBuffer,
    windowsHide: true,
  });
  return stdout;
}

/** Runs a read-only command that may fail on purpose (no upstream, no such ref); null instead of throwing. */
async function gitOrNull(root: string, args: string[]): Promise<string | null> {
  try {
    return (await git(root, args)).trim();
  } catch {
    return null;
  }
}

export const SHA = /^[0-9a-f]{7,40}$/i;

/** Which part of the framework a path belongs to. Paths are repo-relative with forward slashes. */
export function classifyPath(p: string): FileArea {
  if (/^tests\/.+\.ts$/.test(p)) return 'spec';
  if (p.startsWith('src/pages/components/')) return 'component';
  if (p.startsWith('src/pages/')) return 'page-object';
  if (p.startsWith('src/flows/')) return 'flow';
  if (p.startsWith('src/fixtures/')) return 'fixture';
  if (p.startsWith('src/data/')) return 'data';
  if (p.startsWith('src/utils/')) return 'util';
  if (
    p.startsWith('src/config/') ||
    ['playwright.config.ts', 'package.json', 'package-lock.json', 'tsconfig.json'].includes(p)
  )
    return 'framework-config';
  if (
    p.startsWith('test-cases/') &&
    p.endsWith('.md') &&
    !p.startsWith('test-cases/_exploration/') &&
    p !== 'test-cases/README.md'
  )
    return 'test-case';
  if (p.startsWith('requirements/')) return 'requirement';
  if (p.startsWith('.github/')) return 'ci';
  if (p.startsWith('.claude/')) return 'agent-workflow';
  if (p.startsWith('dashboard/')) return 'dashboard';
  return 'other';
}

/** GitHub's merge message: "Merge pull request #6 from owner/feat/x". */
export function pullRequestOfMessage(subject: string): { number: number; branch: string | null } | null {
  const m = subject.match(/^Merge pull request #(\d+) from ([^\s/]+)\/(\S+)/);
  if (m) return { number: Number(m[1]), branch: m[3] };
  const n = subject.match(/^Merge pull request #(\d+)\b/);
  return n ? { number: Number(n[1]), branch: null } : null;
}

const KIND: Record<string, ChangeKind> = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'added' };

const SEP = '\x1f';
const REC = '\x1e';
const FORMAT = ['%H', '%h', '%an', '%aI', '%s', '%P'].join(SEP);

/** Parse `git log --format=<REC><FORMAT> --name-status`. Exported for tests. */
export function parseLogWithFiles(out: string, remoteUrl: string | null): CommitInfo[] {
  const commits: CommitInfo[] = [];
  for (const block of out.split(REC)) {
    const [header, ...rest] = block.split('\n');
    const [sha, shortSha, author, date, subject = '', parents = ''] = header.split(SEP);
    if (!sha || !date) continue;
    const merge = parents.trim().split(' ').filter(Boolean).length > 1;
    const files: CommitInfo['files'] = [];
    for (const line of rest) {
      const parts = line.split('\t');
      if (parts.length < 2 || !/^[AMDRCTU]/.test(parts[0])) continue;
      const code = parts[0][0];
      const renamed = code === 'R' || code === 'C';
      const p = renamed ? parts[2] : parts[1];
      if (!p) continue;
      files.push({
        path: p,
        oldPath: renamed ? parts[1] : null,
        kind: KIND[code] ?? 'modified',
        area: classifyPath(p),
      });
    }
    commits.push({
      sha,
      shortSha,
      author,
      date: new Date(date).toISOString(),
      subject,
      url: remoteUrl ? `${remoteUrl}/commit/${sha}` : null,
      merge,
      pullRequest: merge ? pullRequestOfMessage(subject) : null,
      files,
    });
  }
  return commits;
}

/**
 * Recent commits on HEAD with the files each changed. A merge lists what it brought in compared with its first
 * parent (for a pull-request merge: the whole pull request).
 */
export async function commitsWithFiles(
  root: string,
  limit: number,
  remoteUrl: string | null,
  ref?: string,
): Promise<CommitInfo[]> {
  const n = Math.max(1, Math.min(200, Math.floor(limit)));
  const args = ['log', `-n${n}`, `--format=${REC}${FORMAT}`, '--name-status', '-M', '--diff-merges=first-parent'];
  if (ref) args.push(ref, '--');
  return parseLogWithFiles(await git(root, args), remoteUrl);
}

/** The default branch to compare with: origin's HEAD, else origin/main or main. Read from local refs only. */
export async function defaultBase(root: string): Promise<string | null> {
  const head = await gitOrNull(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (head) return head; // e.g. origin/main
  for (const ref of ['origin/main', 'origin/master', 'main', 'master']) {
    if (await gitOrNull(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])) return ref;
  }
  return null;
}

async function leftRight(root: string, range: string): Promise<[number, number] | null> {
  const out = await gitOrNull(root, ['rev-list', '--left-right', '--count', range]);
  const m = out?.match(/^(\d+)\s+(\d+)$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export async function branchStatus(root: string, uncommitted: number): Promise<BranchStatus> {
  const [abbrev, headSha, base, upstream] = await Promise.all([
    gitOrNull(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    gitOrNull(root, ['rev-parse', 'HEAD']),
    defaultBase(root),
    gitOrNull(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']),
  ]);
  const [vsBase, vsUpstream] = await Promise.all([
    base ? leftRight(root, `${base}...HEAD`) : Promise.resolve(null),
    upstream ? leftRight(root, `${upstream}...HEAD`) : Promise.resolve(null),
  ]);
  return {
    branch: abbrev && abbrev !== 'HEAD' ? abbrev : null,
    headSha,
    base,
    behind: vsBase ? vsBase[0] : null,
    ahead: vsBase ? vsBase[1] : null,
    upstream: upstream || null,
    upstreamBehind: vsUpstream ? vsUpstream[0] : null,
    upstreamAhead: vsUpstream ? vsUpstream[1] : null,
    uncommitted,
  };
}

/** One file of a unified diff: changed line ranges on the new side; null = the whole file. */
export interface DiffFile {
  path: string;
  oldPath: string | null;
  kind: ChangeKind;
  ranges: [number, number][] | null;
}

const unquote = (p: string) => (p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1).replace(/\\(.)/g, '$1') : p);

/** Parse `git diff -U0` output. Exported for tests. */
export function parseUnifiedDiff(out: string): DiffFile[] {
  const files: DiffFile[] = [];
  let cur: (DiffFile & { binary: boolean; ranges: [number, number][] }) | null = null;
  const flush = () => {
    if (!cur) return;
    const whole = cur.kind === 'added' || cur.kind === 'deleted' || cur.binary;
    files.push({ path: cur.path, oldPath: cur.oldPath, kind: cur.kind, ranges: whole ? null : cur.ranges });
    cur = null;
  };
  for (const line of out.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush();
      const m = line.match(/^diff --git (?:"?a\/)(.+?)"? (?:"?b\/)(.+?)"?$/);
      const p = m ? unquote(m[2]) : line.slice(11);
      cur = { path: p, oldPath: null, kind: 'modified', ranges: [], binary: false };
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('new file mode')) cur.kind = 'added';
    else if (line.startsWith('deleted file mode')) cur.kind = 'deleted';
    else if (line.startsWith('rename from ')) {
      cur.oldPath = unquote(line.slice(12));
      cur.kind = 'renamed';
    } else if (line.startsWith('rename to ')) cur.path = unquote(line.slice(10));
    else if (line.startsWith('Binary files ')) cur.binary = true;
    else if (line.startsWith('+++ ') && !line.startsWith('+++ /dev/null'))
      cur.path = unquote(line.slice(4)).replace(/^b\//, '');
    else if (line.startsWith('--- ') && !line.startsWith('--- /dev/null') && cur.kind === 'deleted')
      cur.path = unquote(line.slice(4)).replace(/^a\//, '');
    else if (line.startsWith('@@')) {
      const h = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
      if (!h) continue;
      const start = Number(h[1]);
      const count = h[2] === undefined ? 1 : Number(h[2]);
      // A pure deletion has no new lines: mark the lines on either side of where the text was removed.
      cur.ranges.push(count > 0 ? [start, start + count - 1] : [Math.max(1, start), start + 1]);
    }
  }
  flush();
  return files;
}

const DIFF_FLAGS = ['--no-color', '--no-ext-diff', '--no-textconv', '-U0', '-M'];

/** Tracked changes in the working tree and index compared with HEAD, plus untracked files. */
export async function workingDiff(root: string, untracked: string[]): Promise<DiffFile[]> {
  const out = await git(root, ['diff', ...DIFF_FLAGS, 'HEAD', '--'], 64 * 1024 * 1024);
  const files = parseUnifiedDiff(out);
  const seen = new Set(files.map((f) => f.path));
  for (const p of untracked) if (!seen.has(p)) files.push({ path: p, oldPath: null, kind: 'untracked', ranges: null });
  return files;
}

/** Committed changes on this branch since it left `base` (three-dot: from the merge base). */
export async function branchDiff(root: string, base: string): Promise<DiffFile[]> {
  const out = await git(root, ['diff', ...DIFF_FLAGS, `${base}...HEAD`, '--'], 64 * 1024 * 1024);
  return parseUnifiedDiff(out);
}

/** What changed from commit `from` to commit `to` (two-dot). Both must come from resolveCommit. */
export async function rangeDiff(root: string, from: string, to: string): Promise<DiffFile[]> {
  const out = await git(root, ['diff', ...DIFF_FLAGS, from, to, '--'], 64 * 1024 * 1024);
  return parseUnifiedDiff(out);
}

/** Full SHA of a commit, or null when `sha` is not a commit in this repository. Only hex input is accepted. */
export async function resolveCommit(root: string, sha: string): Promise<string | null> {
  if (!SHA.test(sha)) return null;
  return gitOrNull(root, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]);
}

/** What one commit changed (a merge: compared with its first parent). `sha` must come from resolveCommit. */
export async function commitDiff(root: string, sha: string): Promise<DiffFile[]> {
  const out = await git(
    root,
    ['show', ...DIFF_FLAGS, '--format=', '--diff-merges=first-parent', sha, '--'],
    64 * 1024 * 1024,
  );
  return parseUnifiedDiff(out);
}

/** The commit itself, with its files. `sha` must come from resolveCommit. */
export async function commitInfo(root: string, sha: string, remoteUrl: string | null): Promise<CommitInfo | null> {
  return (await commitsWithFiles(root, 1, remoteUrl, sha))[0] ?? null;
}

/**
 * The pull request that brought `sha` into HEAD: the oldest GitHub merge commit ("Merge pull request #N") that
 * has `sha` as an ancestor. Null when the commit was not merged through a pull request (or not yet).
 */
export async function mergingPullRequest(root: string, sha: string): Promise<number | null> {
  if (!SHA.test(sha)) return null;
  const out = await gitOrNull(root, ['log', '--merges', '--ancestry-path', '--reverse', `--format=%s`, `${sha}..HEAD`]);
  for (const subject of out?.split('\n') ?? []) {
    const pr = pullRequestOfMessage(subject);
    if (pr) return pr.number;
  }
  return null;
}

/** Untracked files that are not ignored (new files nobody has added yet). */
export async function untrackedFiles(root: string): Promise<string[]> {
  const out = await git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  return out.split('\0').filter(Boolean);
}

/** Local branch names (for finding Jira keys such as p2p-12-approve in them). */
export async function localBranches(root: string): Promise<string[]> {
  const out = await gitOrNull(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']);
  return out ? out.split('\n').filter(Boolean) : [];
}

/** Subjects of the latest commits on HEAD (for Jira keys named in commit messages). */
export async function recentSubjects(root: string, limit: number): Promise<{ sha: string; subject: string }[]> {
  const out = await gitOrNull(root, ['log', `-n${Math.max(1, Math.min(500, limit))}`, `--format=%h${SEP}%s`]);
  return (out ?? '')
    .split('\n')
    .map((l) => l.split(SEP))
    .filter(([sha]) => !!sha)
    .map(([sha, subject = '']) => ({ sha, subject }));
}

/** A file's text at a revision (`git show <rev>:<path>`); null when it does not exist there. `rev` is HEAD or a
 * full SHA from resolveCommit, `p` a path from git's own diff output. */
export async function fileAt(root: string, rev: string, p: string): Promise<string | null> {
  if (rev !== 'HEAD' && !SHA.test(rev)) return null;
  try {
    return await git(root, ['show', '--no-textconv', `${rev}:${p}`], 32 * 1024 * 1024);
  } catch {
    return null;
  }
}
