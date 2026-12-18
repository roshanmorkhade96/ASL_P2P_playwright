// Git for code review. Reads: which code files differ from HEAD, and their HEAD / index / working versions.
// The ONE write: after a person approves a file, stage exactly the content they reviewed (the git index is the
// "last approved" state in this repository's workflow). Nothing here commits, pushes, checks out, resets or deletes a
// working file. Every call is a fixed argument list without a shell; paths are checked before they reach git.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../http.ts';

/** Code the agents write and people review: TypeScript under tests/ and src/. */
export const CODE_PATH = /^(tests|src)\/[\w./@-]+\.(ts|tsx|js|mjs|json)$/;

export function codePath(rel: unknown): string {
  const p = typeof rel === 'string' ? path.posix.normalize(rel.replace(/\\/g, '/')) : '';
  if (!CODE_PATH.test(p) || p.split('/').includes('..'))
    throw new HttpError(400, `not a reviewable code file: ${String(rel)}`);
  return p;
}

export function git(root: string, args: string[], input?: Buffer): string {
  return execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
    cwd: root,
    input,
    timeout: 15_000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).toString('utf8');
}

export const sha256 = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');

export function workingHash(root: string, rel: string): string {
  const file = path.join(root, rel);
  return fs.existsSync(file) ? sha256(fs.readFileSync(file)) : 'deleted';
}

/** Code files that differ from HEAD (staged, unstaged or untracked) under tests/ and src/. */
export function changedCodeFiles(root: string): string[] {
  let out: string;
  try {
    out = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', 'tests', 'src']);
  } catch {
    return [];
  }
  const parts = out.split('\0').filter(Boolean);
  const paths = new Set<string>();
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    const x = e[0];
    paths.add(e.slice(3));
    if (x === 'R' || x === 'C') i++; // the next entry is the old path of a rename
  }
  return [...paths].filter((p) => CODE_PATH.test(p)).sort();
}

export interface FileGitState {
  path: string;
  /** Compared with HEAD. */
  changeType: 'added' | 'modified' | 'deleted' | 'unchanged';
  headBlob: string | null;
  indexBlob: string | null;
  workBlob: string | null;
  /** sha256 of the working file, or 'deleted'. */
  contentHash: string;
  /** The working version is exactly what is staged (and it differs from HEAD). */
  staged: boolean;
}

function blobs(out: string, field: (cols: string[]) => string): Map<string, string> {
  const m = new Map<string, string>();
  for (const entry of out.split('\0').filter(Boolean)) {
    const [meta, p] = entry.split('\t');
    m.set(p, field(meta.split(' ')));
  }
  return m;
}

/** HEAD / index / working state of each path, in three git calls. */
export function fileStates(root: string, paths: string[]): FileGitState[] {
  if (!paths.length) return [];
  let head = new Map<string, string>();
  let index = new Map<string, string>();
  try {
    head = blobs(git(root, ['ls-tree', '-z', 'HEAD', '--', ...paths]), (c) => c[2]);
  } catch {
    head = new Map(); // no commit yet
  }
  try {
    index = blobs(git(root, ['ls-files', '-s', '-z', '--', ...paths]), (c) => c[1]);
  } catch {
    index = new Map();
  }
  const existing = paths.filter((p) => fs.existsSync(path.join(root, p)));
  const work = new Map<string, string>();
  if (existing.length) {
    const ids = git(root, ['hash-object', '--', ...existing])
      .trim()
      .split(/\r?\n/);
    existing.forEach((p, i) => work.set(p, ids[i]));
  }
  return paths.map((p) => {
    const h = head.get(p) ?? null;
    const ix = index.get(p) ?? null;
    const w = work.get(p) ?? null;
    const changeType =
      !h && w ? 'added' : h && !w ? 'deleted' : h === w ? 'unchanged' : !h && !w ? 'deleted' : 'modified';
    return {
      path: p,
      changeType,
      headBlob: h,
      indexBlob: ix,
      workBlob: w,
      contentHash: w ? workingHash(root, p) : 'deleted',
      staged: changeType !== 'unchanged' && ix === w,
    };
  });
}

/** A version of a file as text: 'HEAD' (last commit) or 'index' (last approved); null when it has none. */
export function versionText(root: string, rel: string, which: 'HEAD' | 'index'): string | null {
  try {
    return git(root, ['show', '--no-textconv', `${which === 'HEAD' ? 'HEAD' : ''}:${rel}`]);
  } catch {
    return null;
  }
}

/** Recent commits that touched the file. */
export function fileCommits(
  root: string,
  rel: string,
  limit = 15,
): { sha: string; at: string; author: string; subject: string }[] {
  try {
    return git(root, ['log', `-n${limit}`, '--format=%H%x1f%aI%x1f%an%x1f%s', '--', rel])
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [sha, at, author, subject] = l.split('\x1f');
        return { sha, at, author, subject };
      });
  } catch {
    return [];
  }
}

/**
 * Stage exactly `content` (the reviewed bytes) for `rel`, or its deletion when content is null. The working file must
 * still hold that content; the caller checks the hash first.
 */
export function stageReviewed(root: string, rel: string, content: Buffer | null): void {
  const p = codePath(rel);
  if (content === null) {
    git(root, ['update-index', '--force-remove', '--', p]);
    return;
  }
  const blob = git(root, ['hash-object', '-w', '--stdin', `--path=${p}`], content).trim();
  if (!/^[0-9a-f]{40,64}$/.test(blob)) throw new Error('git hash-object returned no id');
  const existing = git(root, ['ls-files', '-s', '-z', '--', p]).split(' ')[0];
  const mode = existing === '100755' ? '100755' : '100644';
  git(root, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${p}`]);
}

/** True when commit `a` is `b` or an ancestor of it; null when either commit is not in the local clone. */
export function isAncestor(root: string, a: string, b: string): boolean | null {
  if (!/^[0-9a-f]{7,40}$/i.test(a) || !/^[0-9a-f]{7,40}$/i.test(b)) return null;
  try {
    git(root, ['cat-file', '-e', `${a}^{commit}`]);
    git(root, ['cat-file', '-e', `${b}^{commit}`]);
  } catch {
    return null;
  }
  try {
    git(root, ['merge-base', '--is-ancestor', a, b]);
    return true;
  } catch {
    return false;
  }
}

/** HEAD commit and branch, or nulls outside a git repository. */
export function headOf(root: string): { sha: string | null; branch: string | null } {
  try {
    const sha = git(root, ['rev-parse', 'HEAD']).trim();
    let branch: string | null = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    if (branch === 'HEAD') branch = null;
    return { sha, branch };
  } catch {
    return { sha: null, branch: null };
  }
}
