// Moves the Jira card(s) named in some text to a board column.
//   node scripts/jira-move.mjs "In Progress" P2P-5
//   node scripts/jira-move.mjs "In Review" "p2p-5-approve-requisition P2P-5: automate approve requisition"
// Keys are found anywhere in the text (branch names in lower case count). Text without a key is not an error.
// Used by Claude's gated workflow (To Do -> In Progress) and by .github/workflows/jira-pr-status.yml
// (PR opened -> In Review, PR merged -> Done). Jira errors are warnings: they never fail a CI job.
import { jiraConfigured, keysIn, moveTo, PROJECT } from './jira-api.mjs';

const [target, ...text] = process.argv.slice(2);
if (!target || !text.length) {
  console.error('Usage: node scripts/jira-move.mjs "<status>" <text containing the Jira key>...');
  process.exit(1);
}
const keys = keysIn(text.join(' '));
if (!PROJECT) {
  console.log('jira-move: JIRA_PROJECT not set, nothing to move');
  process.exit(0);
}
if (!keys.length) {
  console.log(`jira-move: no ${PROJECT}-<number> key in "${text.join(' ')}", nothing to move`);
  process.exit(0);
}
if (!jiraConfigured) {
  console.log('::warning::jira-move: JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN not set, skipping');
  process.exit(0);
}
for (const key of keys) {
  try {
    console.log(`${key}: ${await moveTo(key, target)}`);
  } catch (err) {
    console.log(`::warning::jira-move ${key}: ${err.message}`);
  }
}
