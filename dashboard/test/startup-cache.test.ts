// The first load after a restart: the saved test list is reused only while the tests are unchanged, and read-only
// views share one set of git calls for a moment.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fingerprint, TestLister, type TestList } from '../server/repo/test-list.ts';
import { sharedRepoState } from '../server/repo/git.ts';

const LIST: TestList = {
  tests: [{ title: 'AUTH-01 sign in', file: 'tests/auth/login.spec.ts', line: 3, projects: ['chromium'], tags: [] }],
  projects: ['chromium'],
  listedAt: '2026-12-18T10:00:00.000Z',
};

function repo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-startup-'));
  fs.mkdirSync(path.join(root, 'tests', 'auth'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tests', 'auth', 'login.spec.ts'), "test('AUTH-01 sign in', () => {});\n");
  fs.writeFileSync(path.join(root, 'playwright.config.ts'), 'export default {};\n');
  const cacheFile = path.join(root, '.dashboard', 'test-list.json');
  fs.mkdirSync(path.dirname(cacheFile));
  return { root, cacheFile };
}

describe('saved test list', () => {
  it('answers from the saved list while the tests are unchanged, without starting Playwright', async () => {
    const { root, cacheFile } = repo();
    fs.writeFileSync(cacheFile, JSON.stringify({ fp: fingerprint(root), value: LIST }));
    // Playwright is not installed in this folder, so any real listing would fail.
    expect(await new TestLister(root, cacheFile).get()).toEqual(LIST);
  });

  it('lists again when a test file is edited, added or deleted, or the saved file is damaged', async () => {
    const { root, cacheFile } = repo();
    const spec = path.join(root, 'tests', 'auth', 'login.spec.ts');
    const save = () => fs.writeFileSync(cacheFile, JSON.stringify({ fp: fingerprint(root), value: LIST }));
    const relists = () => expect(new TestLister(root, cacheFile).get()).rejects.toThrow(/Playwright is not installed/);

    save();
    fs.appendFileSync(spec, '// edited\n');
    await relists();

    save();
    fs.writeFileSync(path.join(root, 'tests', 'auth', 'logout.spec.ts'), '');
    await relists();

    save();
    fs.rmSync(path.join(root, 'tests', 'auth', 'logout.spec.ts'));
    await relists();

    fs.writeFileSync(cacheFile, '{ not json');
    await relists();
  });

  it('works without a cache file, as before', async () => {
    const { root } = repo();
    await expect(new TestLister(root).get()).rejects.toThrow(/Playwright is not installed/);
  });
});

describe('shared repo state', () => {
  it('shares one answer between requests that arrive together, and reads git again after 2 seconds', () => {
    const root = path.resolve(import.meta.dirname, '..', '..');
    const a = sharedRepoState(root, 1_000_000);
    expect(sharedRepoState(root, 1_001_500)).toBe(a);
    expect(sharedRepoState(root, 1_002_500)).not.toBe(a);
  });
});
