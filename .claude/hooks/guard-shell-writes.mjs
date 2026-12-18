#!/usr/bin/env node
// PreToolUse hook (Bash | PowerShell). Closes the gap left by require-approved-cases.mjs, which only sees
// Write / Edit / MultiEdit: a shell command could otherwise change guarded files without any gate.
//
// If a command both mentions a guarded path (tests/, test-cases/, src/pages/, test-plans/, requirements/REQ-*)
// and does something that can
// change files (redirect, sed -i, Set-Content, cp/mv/rm, git checkout/restore/rm, inline scripts ...),
// the user is asked to confirm. Read-only commands (cat, grep, git diff, git add, npx playwright test) pass.
//
// This is a heuristic, not a sandbox (e.g. `cd tests && echo x > a.spec.ts` slips through). The real
// backstop for every contributor is the git pre-commit hook and CI (.githooks/, .github/workflows/).

const GUARDED =
  /(?:^|[\s"'`=(,:/\\])(tests|test-cases|test-plans|src[\\/]+pages|requirements[\\/]+REQ-)(?=[\\/\s"'`;|&)\d]|$)/i;

const MUTATING = [
  /(?<![0-9&])>>?(?!\s*&|\s*\$null|\s*\/dev\/null|\s*NUL\b)/, // redirect into a file (not 2>&1, >/dev/null, >$null)
  /\|\s*tee\b/,
  /\bsed\b[^|;&]*\s-[a-zA-Z]*i/, // sed -i / sed -Ei
  /\bperl\b[^|;&]*\s-[a-zA-Z]*i/,
  /\b(?:cp|mv|rm|rmdir|touch|truncate|dd|ln|unlink|patch)\b/,
  /\bgit\s+(?:checkout|restore|rm|mv|apply|reset|stash|clean|am|cherry-pick|revert|merge|rebase|pull)\b/,
  /\b(?:Set|Add|Clear)-Content\b|\bOut-File\b|\b(?:New|Remove|Copy|Move|Rename)-Item\b|\bSet-ItemProperty\b/i,
  /\[(?:System\.)?IO\.File\]::/i,
  /\b(?:writeFile|appendFile|createWriteStream|copyFile|rename|unlink|rmSync|rm)(?:Sync)?\s*\(/,
  /\bopen\s*\([^)]*['"][wa]\+?['"]/, // python open(..., 'w')
  /\b(?:node|python3?|py|deno|bun|ruby|pwsh|powershell)\b[^|;&]*\s-(?:e|c|Command)\b/i, // inline scripts
];

let raw = '';
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  try {
    const payload = JSON.parse(raw || '{}');
    const command = String(payload.tool_input?.command ?? '');
    const path = command.match(GUARDED);
    const writer = path && MUTATING.find((re) => re.test(command));
    if (!writer) process.exit(0);

    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason:
            `Approval gate: this shell command may change guarded files under "${path[1]}" ` +
            `(tests/, test-cases/, test-plans/, src/pages/ and requirements/REQ-* are gated). Agents must change them with Edit/Write so ` +
            `the approval hook can check the change. Confirm only if you approve this command.`,
        },
      }),
    );
  } catch {
    // Unparseable payload: no opinion; the file-edit hook and pre-commit/CI still apply.
  }
  process.exit(0);
});
