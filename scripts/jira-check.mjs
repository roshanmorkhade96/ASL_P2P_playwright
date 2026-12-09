// Checks the Jira connection used by scripts/jira-sync.mjs, step by step, and says what to fix.
// Usage: npm run jira:check            (asks for anything not set in the environment; the token is hidden)
// Env:   JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT (asked for when not set)
import readline from 'node:readline';
import dotenv from 'dotenv';

dotenv.config({ quiet: true }); // local runs: JIRA_* from .env (git-ignored); CI uses secrets

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => rl.output.write(s.startsWith(question) ? s : s.includes('\n') ? '\n' : '');
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

const base = (process.env.JIRA_BASE_URL || (await ask('Jira site (https://<name>.atlassian.net): ')))
  .trim()
  .replace(/\/(jira|browse)\b.*$/, '')
  .replace(/\/$/, '');
const email = process.env.JIRA_EMAIL || (await ask('Jira login email: '));
const token = process.env.JIRA_API_TOKEN || (await ask('Jira API token (hidden): ', true));
const projectKey = (process.env.JIRA_PROJECT || (await ask('Jira project key (e.g. P2P): '))).trim().toUpperCase();
const auth = `Basic ${Buffer.from(`${email.trim()}:${token.trim()}`).toString('base64')}`;

async function get(url) {
  const res = await fetch(`${base}/rest/api/2${url}`, { headers: { Authorization: auth, Accept: 'application/json' } });
  return { status: res.status, body: res.ok ? await res.json() : await res.text() };
}

function fail(step, msg) {
  console.log(`❌ ${step}\n   ${msg}`);
  process.exit(1);
}

console.log(`\nChecking ${base} as ${email} …\n`);

let r;
try {
  r = await get('/serverInfo');
} catch (err) {
  fail('Site reachable', `${err.cause?.code ?? err.message}: check the address (only https://<name>.atlassian.net).`);
}
if (r.status !== 200) fail('Site reachable', `HTTP ${r.status}: check the address.`);
console.log('✅ Site reachable');

r = await get('/myself');
if (r.status === 401 || r.status === 403) {
  fail(
    'Login',
    `HTTP ${r.status}: email + token rejected. Use the email you log in to Jira with, and a token from ` +
      'https://id.atlassian.com/manage-profile/security/api-tokens created by that same account (no spaces).',
  );
}
if (r.status !== 200) fail('Login', `HTTP ${r.status}: ${String(r.body).slice(0, 200)}`);
console.log(`✅ Login works: ${r.body.displayName}`);

r = await get(`/project/${projectKey}`);
if (r.status !== 200) {
  const all = await get('/project');
  const keys = all.status === 200 ? all.body.map((p) => `${p.key} (${p.name})`).join(', ') : '—';
  fail(`Project ${projectKey}`, `not visible to this account. Projects it can see: ${keys || 'none'}`);
}
console.log(`✅ Project ${projectKey}: ${r.body.name}`);

r = await get(
  `/search?jql=${encodeURIComponent(`project = ${projectKey} ORDER BY created DESC`)}&maxResults=10&fields=summary,status`,
);
if (r.status !== 200)
  r = await get(
    `/search/jql?jql=${encodeURIComponent(`project = ${projectKey} ORDER BY created DESC`)}&maxResults=10&fields=summary,status`,
  );
const issues = r.status === 200 ? (r.body.issues ?? []) : [];
if (!issues.length) {
  fail(
    'Issues',
    `project ${projectKey} has no work items yet. Create a card on the board, then link cases to its key.`,
  );
}
console.log(`✅ Issues (latest ${issues.length}):`);
for (const i of issues) console.log(`   ${i.key.padEnd(8)} ${i.fields.status.name.padEnd(12)} ${i.fields.summary}`);

r = await get(`/issue/${issues[0].key}/transitions`);
if (r.status === 200) {
  console.log(`✅ ${issues[0].key} can move to: ${r.body.transitions.map((t) => `"${t.to.name}"`).join(', ')}`);
  console.log('   Use these exact names for JIRA_PASS_STATUS / JIRA_FAIL_STATUS.');
}
console.log('\nAll good: jira-sync will work with these values.');
