import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A throwaway repository layout with the given files (repo-relative path -> content). Not a git repo. */
export function tempRepo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-dash-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

export const CASE_FILE = `# Sign-in

Requirement: REQ-01

## Cases

### SGN-01 — Requester lands on My requests
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-01
- **Data impact:** None
- **Automated in:** tests/auth/sign-in.spec.ts
- **Approved:** alex, 2026-12-01

**Starting point:** Signed out, on the login page.

**Steps:**
1. Choose "Requester" in "Sign in as".
2. Click "Continue".
   The workspace opens.

**Expected:**
- The heading "My requests" is shown.
- The side menu is minimal.

### SGN-02 — Budget Holder lands on My tasks
- **Status:** Approved
- **Priority:** Medium
- **Requirement:** REQ-02
- **Automated in:** —
- **Approved:** —

**Steps:**
1. Choose "Budget Holder".

**Expected:**
- "My tasks" is shown.

### SGN-03 — Draft case
- **Status:** Draft
- **Priority:** Low
- **Requirement:** —

### SGN-04 — Retired case
- **Status:** Deprecated
- **Priority:** Low
- **Requirement:** REQ-01

### SGN-05 — Changed requirement
- **Status:** Needs-update
- **Priority:** High
- **Requirement:** REQ-01

### SGN-06 — Automated but the test was deleted
- **Status:** Automated
- **Priority:** High
- **Requirement:** REQ-02

## Notes for automation
Not a case.
`;

export const TEST = (title: string, file = 'tests/auth/sign-in.spec.ts', line = 5) => ({
  title,
  file,
  line,
  projects: ['chromium'],
  tags: [],
});

/** A real git repository in a temp folder. Commits use a fixed test identity; nothing global is changed. */
export function gitRepo(files: Record<string, string>) {
  const root = tempRepo(files);
  const g = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  g('init', '-q', '-b', 'main');
  g('add', '-A');
  g('commit', '-q', '-m', 'initial');
  const write = (rel: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  };
  const commit = (message: string) => {
    g('add', '-A');
    g('commit', '-q', '-m', message);
    return g('rev-parse', 'HEAD');
  };
  return { root, g, write, commit };
}
