// Dashboard accounts, managed on this machine only (the web app can sign in, never create or change accounts).
//
//   npm run dashboard:users -- list
//   npm run dashboard:users -- add <username> --name "<display name>" --role test_lead|senior_qa|tester
//   npm run dashboard:users -- password <username>
//   npm run dashboard:users -- disable <username>      (also ends its sessions)
//   npm run dashboard:users -- enable <username>
//   npm run dashboard:users -- role <username> test_lead|senior_qa|tester   (also ends its sessions)
//
// Passwords are typed at a hidden prompt (or piped on stdin, one line), never passed as arguments.
import readline from 'node:readline';
import { loadEnv, readConfig } from '../config.ts';
import { openDb } from '../db/index.ts';
import { createUser, listUsers, ROLE_LABEL, ROLES, setDisabled, setPassword, setRole } from '../auth/users.ts';

function usage(msg?: string): never {
  if (msg) console.error(msg);
  console.error(
    'Usage: users list | add <username> --name "<name>" --role <test_lead|senior_qa|tester> | password <username> | disable <username> | enable <username> | role <username> <role>',
  );
  process.exit(2);
}

async function askPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    throw new Error('no password on stdin');
  }
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let shown = false;
    out._writeToOutput = (s: string) => {
      if (!shown) {
        out.output.write(s);
        shown = true;
      }
    };
    rl.question(prompt, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function newPassword(): Promise<string> {
  const a = await askPassword('Password (10+ characters): ');
  if (process.stdin.isTTY) {
    const b = await askPassword('Repeat password: ');
    if (a !== b) throw new Error('The passwords do not match.');
  }
  return a;
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  loadEnv();
  const [cmd, username, ...rest] = process.argv.slice(2);
  if (!cmd) usage();
  const { db } = openDb(readConfig().dbFile);
  try {
    if (cmd === 'list') {
      const users = listUsers(db);
      if (!users.length)
        console.log('No accounts yet. Add the first Test Lead with: add <username> --name "<name>" --role test_lead');
      for (const u of users)
        console.log(
          `${u.username.padEnd(20)} ${u.displayName.padEnd(28)} ${ROLE_LABEL[u.role].padEnd(10)} ${u.disabled ? 'disabled' : 'active'}`,
        );
      return;
    }
    if (!username) usage('A username is required.');
    if (cmd === 'add') {
      const name = flag(rest, '--name');
      const role = flag(rest, '--role');
      if (!name || !role) usage(`--name and --role are required (roles: ${ROLES.join(', ')}).`);
      const u = createUser(db, { username, displayName: name, role, password: await newPassword() });
      console.log(`Added ${u.username} (${u.displayName}, ${ROLE_LABEL[u.role]}).`);
    } else if (cmd === 'password') {
      setPassword(db, username, await newPassword());
      console.log(`Password changed for ${username}; their sessions were ended.`);
    } else if (cmd === 'disable' || cmd === 'enable') {
      setDisabled(db, username, cmd === 'disable');
      console.log(`${username} ${cmd}d.`);
    } else if (cmd === 'role') {
      const role = rest[0];
      if (!role) usage(`A role is required (${ROLES.join(', ')}).`);
      const before = listUsers(db).find((u) => u.username.toLowerCase() === username.toLowerCase());
      setRole(db, username, role);
      db.prepare(
        `INSERT INTO audit_event (ts, action, actor, actor_kind, source, subject, prev_state, new_state)
         VALUES (?, 'user.role', 'command line', 'human', 'cli', ?, ?, ?)`,
      ).run(new Date().toISOString(), username, before?.role ?? null, role);
      console.log(`${username} is now ${ROLE_LABEL[role as keyof typeof ROLE_LABEL]}; their sessions were ended.`);
    } else usage(`Unknown command "${cmd}".`);
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
