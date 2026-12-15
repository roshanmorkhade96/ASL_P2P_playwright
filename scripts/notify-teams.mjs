// Posts the run summary to a Microsoft Teams channel as an Adaptive Card.
//
// Teams side (one-time): in the channel, ... → Workflows → "Post to a channel when a webhook request is received",
// then copy the URL it gives you into the TEAMS_WEBHOOK_URL secret (or .env locally).
//
//   node scripts/notify-teams.mjs              post (skips with a notice when TEAMS_WEBHOOK_URL is not set)
//   node scripts/notify-teams.mjs --dry-run    print the card JSON instead of posting
//
// Optional: REPORT_URL (adds an "Open Allure report" button; the workflow passes the GitHub Pages link),
//           REPORT_DOWNLOAD_URL (used instead when REPORT_URL is empty: a "Download Allure report" button),
//           GOOGLE_SHEET_ID or SHEET_URL (adds an "Open tracker sheet" button).
import path from 'node:path';
import dotenv from 'dotenv';
import { root, readResults, countResults, caseStats, runInfo, formatIst } from './run-summary.mjs';

dotenv.config({ path: path.join(root, '.env'), quiet: true });

const dryRun = process.argv.includes('--dry-run');
const webhook = (process.env.TEAMS_WEBHOOK_URL ?? '').trim();
if (!webhook && !dryRun) {
  console.log('notify-teams: TEAMS_WEBHOOK_URL is not set; skipping the Teams post.');
  process.exit(0);
}

const results = readResults();
if (!results.length) {
  console.log('notify-teams: no Allure results found; nothing to post.');
  process.exit(0);
}

const run = runInfo();
const totals = countResults(results);
const cases = caseStats();
const problems = totals.failed + totals.broken;
const ok = problems === 0;

const projects = [...new Set(results.map((r) => r.project))];
const perBrowser = projects.map((p) => {
  const c = countResults(results.filter((r) => r.project === p));
  return {
    title: p,
    value: `${c.passed}/${c.total} passed${c.failed + c.broken ? `, ${c.failed + c.broken} failed` : ''}`,
  };
});

const failures = results.filter((r) => r.status === 'failed' || r.status === 'broken');
const shown = failures.slice(0, 10);
const sheetId = (process.env.GOOGLE_SHEET_ID ?? '').trim();
const sheetUrl =
  (process.env.SHEET_URL ?? '').trim() || (sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}` : '');
// The published Allure report (GitHub Pages); the card links to the report, not to the CI run.
const reportUrl = (process.env.REPORT_URL ?? '').trim();
// Fallback when the report was not published: the run's allure-report artifact (a zip; needs a GitHub sign-in).
const reportDownloadUrl = (process.env.REPORT_DOWNLOAD_URL ?? '').trim();
const reportAction = reportUrl
  ? { type: 'Action.OpenUrl', title: 'Open Allure report', url: reportUrl }
  : reportDownloadUrl
    ? { type: 'Action.OpenUrl', title: 'Download Allure report', url: reportDownloadUrl }
    : null;

const card = {
  $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
  type: 'AdaptiveCard',
  version: '1.4',
  msteams: { width: 'Full' },
  body: [
    {
      type: 'TextBlock',
      size: 'Large',
      weight: 'Bolder',
      text: 'ASL Procure-to-Payment: daily regression',
      wrap: true,
    },
    {
      type: 'TextBlock',
      size: 'Medium',
      weight: 'Bolder',
      color: ok ? 'Good' : 'Attention',
      text: ok ? `PASSED: ${totals.passed}/${totals.total}` : `FAILED: ${problems} of ${totals.total}`,
      spacing: 'Small',
    },
    {
      type: 'TextBlock',
      isSubtle: true,
      spacing: 'None',
      wrap: true,
      text: `${formatIst(run.when)} · ${run.trigger}${run.commit ? ` · ${run.commit}` : ''}`,
    },
    {
      type: 'FactSet',
      spacing: 'Medium',
      facts: [
        { title: 'Passed', value: String(totals.passed) },
        { title: 'Failed', value: String(totals.failed) },
        { title: 'Broken', value: String(totals.broken) },
        { title: 'Skipped', value: String(totals.skipped) },
        ...(totals.flaky ? [{ title: 'Flaky (passed on retry)', value: String(totals.flaky) }] : []),
        { title: 'Duration', value: `${Math.round(totals.durationMs / 6000) / 10} min` },
      ],
    },
    { type: 'TextBlock', weight: 'Bolder', text: 'By browser', spacing: 'Medium' },
    { type: 'FactSet', facts: perBrowser },
    { type: 'TextBlock', weight: 'Bolder', text: 'Test cases', spacing: 'Medium' },
    {
      type: 'FactSet',
      facts: [
        { title: 'Automated', value: `${cases.automated} of ${cases.live} (${cases.coveragePct}%)` },
        { title: 'Approved, awaiting automation', value: String(cases.approvedPending) },
        { title: 'Draft (awaiting review)', value: String(cases.draft) },
      ],
    },
    ...(shown.length
      ? [
          { type: 'TextBlock', weight: 'Bolder', color: 'Attention', text: 'Failed tests', spacing: 'Medium' },
          ...shown.map((f) => ({
            type: 'TextBlock',
            wrap: true,
            spacing: 'Small',
            text: `**${f.name}** (${f.project})${f.message ? `\n\n${f.message}` : ''}`,
          })),
          ...(failures.length > shown.length
            ? [{ type: 'TextBlock', isSubtle: true, text: `…and ${failures.length - shown.length} more` }]
            : []),
        ]
      : []),
  ],
  actions: [
    ...(reportAction ? [reportAction] : []),
    ...(sheetUrl ? [{ type: 'Action.OpenUrl', title: 'Open tracker sheet', url: sheetUrl }] : []),
  ],
};

const payload = {
  type: 'message',
  attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }],
};

if (dryRun) {
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

const res = await fetch(webhook, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});
if (!res.ok) {
  console.error(`notify-teams: Teams answered ${res.status} ${res.statusText}: ${(await res.text()).slice(0, 300)}`);
  process.exit(1);
}
console.log(`notify-teams: posted to Teams (${res.status}).`);
