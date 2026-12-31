import { describe, expect, it } from 'vitest';
import {
  branchStatus,
  classifyPath,
  commitDiff,
  commitsWithFiles,
  fileAt,
  mergingPullRequest,
  parseLogWithFiles,
  parseUnifiedDiff,
  pullRequestOfMessage,
  resolveCommit,
  untrackedFiles,
  workingDiff,
} from '../server/repo/changes.ts';
import { gitRepo } from './helpers.ts';

describe('diff and log parsing', () => {
  it('reads changed line ranges, pure deletions, added, deleted, renamed and binary files', () => {
    const diff = [
      'diff --git a/src/pages/LoginPage.ts b/src/pages/LoginPage.ts',
      'index 1..2 100644',
      '--- a/src/pages/LoginPage.ts',
      '+++ b/src/pages/LoginPage.ts',
      '@@ -10,2 +10,3 @@ export class LoginPage',
      '@@ -20 +21 @@',
      '@@ -30,2 +31,0 @@',
      'diff --git a/tests/new.spec.ts b/tests/new.spec.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/tests/new.spec.ts',
      '@@ -0,0 +1,5 @@',
      'diff --git a/tests/old.spec.ts b/tests/old.spec.ts',
      'deleted file mode 100644',
      '--- a/tests/old.spec.ts',
      '+++ /dev/null',
      '@@ -1,5 +0,0 @@',
      'diff --git a/src/a.ts b/src/b.ts',
      'similarity index 90%',
      'rename from src/a.ts',
      'rename to src/b.ts',
      '@@ -3 +3 @@',
      'diff --git a/img.png b/img.png',
      'Binary files a/img.png and b/img.png differ',
    ].join('\n');
    const files = parseUnifiedDiff(diff);
    expect(files).toEqual([
      {
        path: 'src/pages/LoginPage.ts',
        oldPath: null,
        kind: 'modified',
        ranges: [
          [10, 12],
          [21, 21],
          [31, 32],
        ],
      },
      { path: 'tests/new.spec.ts', oldPath: null, kind: 'added', ranges: null },
      { path: 'tests/old.spec.ts', oldPath: null, kind: 'deleted', ranges: null },
      { path: 'src/b.ts', oldPath: 'src/a.ts', kind: 'renamed', ranges: [[3, 3]] },
      { path: 'img.png', oldPath: null, kind: 'modified', ranges: null },
    ]);
  });

  it('reads commits with their files and the pull request from GitHub merge messages only', () => {
    const R = '\x1e';
    const S = '\x1f';
    const out =
      `${R}aaa${S}aa${S}Ann${S}2026-12-15T10:00:00+05:30${S}Merge pull request #6 from owner/feat/x${S}p1 p2\n\n` +
      `M\tsrc/pages/LoginPage.ts\nR100\tsrc/a.ts\tsrc/b.ts\n` +
      `${R}bbb${S}bb${S}Bo${S}2026-12-14T10:00:00Z${S}fix: mention PR #9 in text${S}p1\n\nA\ttests/x.spec.ts\n`;
    const commits = parseLogWithFiles(out, 'https://github.com/o/r');
    expect(commits[0]).toMatchObject({
      sha: 'aaa',
      merge: true,
      pullRequest: { number: 6, branch: 'feat/x' },
      url: 'https://github.com/o/r/commit/aaa',
      date: '2026-12-15T04:30:00.000Z',
    });
    expect(commits[0].files).toEqual([
      { path: 'src/pages/LoginPage.ts', oldPath: null, kind: 'modified', area: 'page-object' },
      { path: 'src/b.ts', oldPath: 'src/a.ts', kind: 'renamed', area: 'other' },
    ]);
    expect(commits[1]).toMatchObject({ merge: false, pullRequest: null });
    expect(pullRequestOfMessage('Merge branch main into x')).toBeNull();
  });

  it('classifies repository paths by framework area', () => {
    expect(classifyPath('tests/auth/sign-in.spec.ts')).toBe('spec');
    expect(classifyPath('src/pages/components/AppShellComponent.ts')).toBe('component');
    expect(classifyPath('src/pages/LoginPage.ts')).toBe('page-object');
    expect(classifyPath('src/fixtures/index.ts')).toBe('fixture');
    expect(classifyPath('playwright.config.ts')).toBe('framework-config');
    expect(classifyPath('test-cases/auth/login.md')).toBe('test-case');
    expect(classifyPath('test-cases/_exploration/notes.md')).toBe('other');
    expect(classifyPath('requirements/REQ-01-x.md')).toBe('requirement');
    expect(classifyPath('.github/workflows/ci.yml')).toBe('ci');
    expect(classifyPath('dashboard/server/app.ts')).toBe('dashboard');
  });
});

describe('read-only git against a real repository', () => {
  it('lists commits with files, branch status against main, and the PR that merged a commit', async () => {
    const r = gitRepo({ 'src/pages/LoginPage.ts': 'export class LoginPage {}\n' });
    r.g('checkout', '-q', '-b', 'feat/x');
    r.write('tests/a.spec.ts', "test('A-01 x', () => {});\n");
    const featureSha = r.commit('add a test');
    r.g('checkout', '-q', 'main');
    r.g('merge', '-q', '--no-ff', 'feat/x', '-m', 'Merge pull request #7 from owner/feat/x');
    const commits = await commitsWithFiles(r.root, 10, null);
    expect(commits[0]).toMatchObject({ merge: true, pullRequest: { number: 7, branch: 'feat/x' } });
    // A merge lists what it brought in compared with its first parent.
    expect(commits[0].files.map((f) => f.path)).toEqual(['tests/a.spec.ts']);
    expect(await mergingPullRequest(r.root, featureSha)).toBe(7);
    expect(await mergingPullRequest(r.root, 'not-a-sha')).toBeNull();

    r.g('checkout', '-q', '-b', 'feat/y');
    r.write('src/pages/LoginPage.ts', 'export class LoginPage {\n  readonly x = 1;\n}\n');
    r.commit('change login');
    const status = await branchStatus(r.root, 0);
    expect(status).toMatchObject({ branch: 'feat/y', base: 'main', ahead: 1, behind: 0, upstream: null });
  });

  it('reads uncommitted changes (with untracked files) and one commit, at the right revision', async () => {
    const r = gitRepo({ 'tests/a.spec.ts': 'line1\nline2\nline3\n' });
    r.write('tests/a.spec.ts', 'line1\nCHANGED\nline3\n');
    const sha = r.commit('edit line 2');
    r.write('tests/a.spec.ts', 'new top\nline1\nCHANGED\nline3\n'); // uncommitted: shifts every line down
    r.write('tests/b.spec.ts', 'untracked\n');
    expect(await untrackedFiles(r.root)).toEqual(['tests/b.spec.ts']);
    const working = await workingDiff(r.root, await untrackedFiles(r.root));
    expect(working).toEqual([
      { path: 'tests/a.spec.ts', oldPath: null, kind: 'modified', ranges: [[1, 1]] },
      { path: 'tests/b.spec.ts', oldPath: null, kind: 'untracked', ranges: null },
    ]);
    const full = await resolveCommit(r.root, sha.slice(0, 7));
    expect(full).toBe(sha);
    expect(await commitDiff(r.root, sha)).toEqual([
      { path: 'tests/a.spec.ts', oldPath: null, kind: 'modified', ranges: [[2, 2]] },
    ]);
    // The commit's version of the file, not the working tree's.
    expect(await fileAt(r.root, sha, 'tests/a.spec.ts')).toBe('line1\nCHANGED\nline3\n');
    expect(await fileAt(r.root, 'main;rm -rf', 'tests/a.spec.ts')).toBeNull();
  });

  it('refuses anything that is not a known commit hash', async () => {
    const r = gitRepo({ 'a.txt': 'a\n' });
    expect(await resolveCommit(r.root, 'HEAD')).toBeNull();
    expect(await resolveCommit(r.root, '--output=x')).toBeNull();
    expect(await resolveCommit(r.root, 'deadbeefdeadbeef')).toBeNull();
  });
});
