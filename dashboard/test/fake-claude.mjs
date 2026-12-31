#!/usr/bin/env node
// A stand-in for the Claude Code CLI in the Agent Execution Manager tests. It prints the stream-json lines the real
// CLI prints (shapes recorded from Claude Code 2.1 with --output-format stream-json --verbose) and does what the
// control file .fake-claude.json in its working directory says:
//   plan   write test-plans/<REQ-ID>.md and finish
//   cases  write test-cases/req/cases.md and finish
//   deny   a gate hook refuses a Write (permission_denials), nothing is written
//   hang   start, then wait until it is killed
//   crash  exit 3 without a result
//   propose  write control.files (path -> text), then control.proposals to the run's proposals file (the path named in
//            --append-system-prompt), and finish
// It also records the arguments it was given in .fake-claude-args.json, and the BASE_URL it got in .fake-claude-env.json.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
fs.writeFileSync('.fake-claude-args.json', JSON.stringify(args));
fs.writeFileSync('.fake-claude-env.json', JSON.stringify({ BASE_URL: process.env.BASE_URL ?? null }));
const control = JSON.parse(fs.readFileSync('.fake-claude.json', 'utf8'));
const prompt = args[args.indexOf('-p') + 1] ?? '';
const reqId = prompt.split(' ')[1];
const session = args[args.indexOf('--session-id') + 1];
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

out({
  type: 'system',
  subtype: 'init',
  session_id: session,
  model: 'fake-model-1',
  permissionMode: 'dontAsk',
  mcp_servers: [{ name: 'playwright-test', status: 'connected' }],
});
out({
  type: 'assistant',
  message: {
    content: [
      {
        type: 'tool_use',
        id: 'agent-1',
        name: 'Agent',
        input: { subagent_type: 'playwright-test-planner', description: 'Plan' },
      },
    ],
  },
  parent_tool_use_id: null,
});
out({
  type: 'assistant',
  message: {
    content: [
      {
        type: 'tool_use',
        id: 'nav-1',
        name: 'mcp__playwright-test__browser_navigate',
        input: { url: 'https://app.example/login?x=secret' },
      },
    ],
  },
  parent_tool_use_id: 'agent-1',
});

const result = (extra = {}) =>
  out({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 4,
    total_cost_usd: 0.25,
    usage: { input_tokens: 120, output_tokens: 45 },
    result: 'Done.',
    permission_denials: [],
    session_id: session,
    ...extra,
  });

function write(rel, text) {
  fs.mkdirSync(path.dirname(rel), { recursive: true });
  fs.writeFileSync(rel, text);
  out({
    type: 'assistant',
    message: {
      content: [{ type: 'tool_use', id: 'w-1', name: 'Write', input: { file_path: path.resolve(rel), content: text } }],
    },
    parent_tool_use_id: null,
  });
}

if (control.mode === 'plan') {
  write(`test-plans/${reqId}.md`, control.text);
  result();
} else if (control.mode === 'cases') {
  write('test-cases/req/cases.md', control.text);
  result();
} else if (control.mode === 'deny') {
  const target = path.resolve(`test-plans/${reqId}.md`);
  out({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: 'w-2', name: 'Write', input: { file_path: target, content: 'x' } }] },
    parent_tool_use_id: null,
  });
  out({
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'w-2',
          is_error: true,
          content: 'Approval gate: confirm only if you approve this change.',
        },
      ],
    },
  });
  out({
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'nav-1',
          is_error: true,
          content:
            "Permission to use browser_navigate has been denied because Claude Code is running in don't ask mode.",
        },
      ],
    },
  });
  result({
    result: 'I could not write the plan.\n\n## Needs a person\nApprove the write to the plan file.',
    permission_denials: [
      { tool_name: 'Write', tool_use_id: 'w-2', tool_input: { file_path: target, content: 'x' } },
      {
        tool_name: 'mcp__playwright-test__browser_navigate',
        tool_use_id: 'nav-1',
        tool_input: { url: 'https://app.example/' },
      },
    ],
  });
} else if (control.mode === 'propose') {
  for (const [rel, text] of Object.entries(control.files ?? {})) write(rel, text);
  const note = args[args.indexOf('--append-system-prompt') + 1] ?? '';
  const file = /\.dashboard\/agent-runs\/ar-[0-9a-f-]+\/proposals\.json/.exec(note)?.[0];
  if (file && control.proposals) fs.writeFileSync(file, JSON.stringify({ proposals: control.proposals }));
  result();
} else if (control.mode === 'hang') {
  setInterval(() => undefined, 1000);
} else if (control.mode === 'crash') {
  process.stderr.write('something broke\n');
  process.exit(3);
}
