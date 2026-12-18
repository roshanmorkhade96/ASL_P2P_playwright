#!/usr/bin/env node
// PreToolUse hook (Write | Edit | MultiEdit). Enforces the approval gates:
//
//  1. tests/**/*.spec.ts  -> DENY unless every case ID in the file is Approved or Automated,
//                            and the file references at least one case ID.
//  2. test-cases/**/*.md  -> ASK (human confirms) when a case moves into Approved or Automated
//                            from any other status, so an agent can never approve its own cases.
//                            Also ASK when the text of an Approved or Automated case changes: an approved
//                            version is locked (change it through a change request in the QA Command Center).
//  3. src/pages/**/*.ts   -> ASK when an existing locator line is changed or removed.
//                            Adding new locators/methods is allowed without a prompt.
//  4. test-plans/*.md     -> ASK when the plan's Status is Approved before the edit (approved plans are locked).
//  5. requirements/REQ-*.md -> ASK on any change: the QA Command Center writes these snapshots on approval.
//
// Any other file: no opinion (exit 0, no output).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const decide = (decision, reason) => {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: decision,
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
};

/** The file's text after the tool call would run, or null if it cannot be computed. */
function contentAfter(tool, input, before) {
  if (tool === 'Write') return input.content ?? '';
  const edits = tool === 'MultiEdit' ? (input.edits ?? []) : [input];
  let text = before ?? '';
  for (const e of edits) {
    if (typeof e.old_string !== 'string' || typeof e.new_string !== 'string') return null;
    if (e.old_string === '') {
      text = e.new_string + text;
      continue;
    }
    if (!text.includes(e.old_string)) return null; // the tool itself will reject this edit
    text = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  }
  return text;
}

// A case's text without its Status / Approved / Automated in lines (what approval locks).
const FIELD = (name) => new RegExp(`^\\s*-\\s*\\*\\*${name}:\\*\\*`);
const UNLOCKED = [FIELD('Status'), FIELD('Approved'), FIELD('Automated in')];
function caseBodies(text) {
  const out = new Map();
  let id = null;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^###\s+([A-Z][A-Z0-9]{1,9}-\d{2,})\b/);
    if (h) {
      id = h[1];
      out.set(id, [line.trimEnd()]);
      continue;
    }
    if (/^#{1,3}\s/.test(line)) {
      id = null;
      continue;
    }
    if (id && !UNLOCKED.some((re) => re.test(line))) out.get(id).push(line.trimEnd());
  }
  return new Map([...out].map(([k, v]) => [k, v.join('\n').trim()]));
}
const planStatus = (text) => {
  for (const line of text.split(/\r?\n/)) {
    if (/^##\s/.test(line)) return null;
    const m = line.match(/^\s*-\s*\*\*Status:\*\*\s*(.*?)\s*$/);
    if (m) return m[1];
  }
  return null;
};

const LOCATOR_LINE = /getBy[A-Z]\w*\(|\.locator\(|\.filter\(|\.nth\(|\.first\(\)|\.last\(\)/;
const locatorLines = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => LOCATOR_LINE.test(l));

let raw = '';
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', async () => {
  let rel = '';
  try {
    const payload = JSON.parse(raw || '{}');
    const tool = payload.tool_name;
    const input = payload.tool_input ?? {};
    if (!['Write', 'Edit', 'MultiEdit'].includes(tool) || !input.file_path) process.exit(0);

    const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd());
    const file = path.resolve(root, input.file_path);
    rel = path.relative(root, file).split(path.sep).join('/');
    if (rel.startsWith('..')) process.exit(0);

    const isSpec = /^tests\/.+\.spec\.ts$/.test(rel) && rel !== 'tests/seed.spec.ts';
    const isCaseFile = /^test-cases\/.+\.md$/.test(rel) && !rel.endsWith('README.md');
    const isPage = /^src\/pages\/.+\.ts$/.test(rel);
    const isPlan = /^test-plans\/.+\.md$/.test(rel);
    const isSnapshot = /^requirements\/REQ-\d{4}-\d{3,6}\.md$/.test(rel);
    if (!isSpec && !isCaseFile && !isPage && !isPlan && !isSnapshot) process.exit(0);

    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    const after = contentAfter(tool, input, before);
    if (after === null) process.exit(0); // edit cannot apply; let the tool report it

    if (isSnapshot) {
      if (before !== null && before !== after)
        decide(
          'ask',
          `${rel} is the requirement text a Test Lead approved in the QA Command Center. Change the requirement ` +
            `there (a new version), not this file. Confirm only if a person asked for this edit.`,
        );
      process.exit(0);
    }
    if (isPlan) {
      if (before !== null && before !== after && planStatus(before) === 'Approved')
        decide(
          'ask',
          `${rel} is an approved test plan and is locked. Changes go through a change request in the QA Command ` +
            `Center. Confirm only if a person approved this edit.`,
        );
      process.exit(0);
    }

    const lib = await import(pathToFileURL(path.join(root, 'scripts', 'case-catalog.mjs')).href);

    if (isSpec) {
      const { byId } = lib.loadCatalog(root);
      const ids = lib.idsIn(after);
      if (ids.length === 0) {
        decide(
          'deny',
          `${rel}: no test-case ID found. Every test title must start with an approved case ID from test-cases/ ` +
            `(e.g. 'AUTH-01 ...'). Write and approve the plain-English case first.`,
        );
      }
      const bad = ids
        .map((id) => ({ id, c: byId.get(id) }))
        .filter(({ c }) => !c || !lib.AUTOMATABLE.has(c.status))
        .map(({ id, c }) => (c ? `${id} is "${c.status}" (${c.file})` : `${id} does not exist in test-cases/`));
      if (bad.length) {
        decide(
          'deny',
          `${rel}: only Approved or Automated cases may be automated. ${bad.join('; ')}. ` +
            `Get the case approved at Gate 1 first.`,
        );
      }
      process.exit(0);
    }

    if (isCaseFile) {
      const was = new Map(lib.parseCases(before ?? '').map((c) => [c.id, c.status]));
      const now = new Map(lib.parseCases(after).map((c) => [c.id, c.status]));
      // Human-only transitions: into Approved/Automated (approval), into Deprecated (retiring
      // coverage), and deleting a case that was Approved/Automated.
      const gated = [];
      for (const [id, status] of now) {
        const prev = was.get(id);
        if (lib.AUTOMATABLE.has(status) && !lib.AUTOMATABLE.has(prev))
          gated.push(`${id}: ${prev ?? 'new'} -> ${status}`);
        if (status === 'Deprecated' && prev !== 'Deprecated') gated.push(`${id}: ${prev ?? 'new'} -> Deprecated`);
      }
      for (const [id, prev] of was) {
        if (!now.has(id) && lib.AUTOMATABLE.has(prev)) gated.push(`${id}: ${prev} -> deleted`);
      }
      const bodiesBefore = caseBodies(before ?? '');
      const bodiesAfter = caseBodies(after);
      for (const [id, prev] of was) {
        if (lib.AUTOMATABLE.has(prev) && bodiesAfter.has(id) && bodiesAfter.get(id) !== bodiesBefore.get(id))
          gated.push(`${id}: the text of an ${prev} case changes (approved versions are locked)`);
      }
      if (gated.length) {
        decide(
          'ask',
          `Approval gate (${rel}): ${gated.join('; ')}. Only a person may approve, retire or delete test cases. ` +
            `Confirm only if you approve these changes.`,
        );
      }
      process.exit(0);
    }

    if (isPage && before !== null) {
      const remaining = new Set(locatorLines(after));
      const changed = locatorLines(before).filter((l) => !remaining.has(l));
      if (changed.length) {
        decide(
          'ask',
          `Locator gate: this edit changes or removes existing locator(s) in ${rel}, which affects every spec that uses them:\n` +
            changed.map((l) => `  - ${l}`).join('\n') +
            `\nConfirm only if this change was approved.`,
        );
      }
    }
    process.exit(0);
  } catch (err) {
    // Never let a hook bug silently open the gate on guarded files.
    if (
      /^(tests\/.+\.spec\.ts|test-cases\/.+\.md|src\/pages\/.+\.ts|test-plans\/.+\.md|requirements\/REQ-.+\.md)$/.test(
        rel,
      )
    ) {
      decide('ask', `Approval hook could not check ${rel} (${err?.message ?? err}). Review this edit manually.`);
    }
    process.exit(0);
  }
});
