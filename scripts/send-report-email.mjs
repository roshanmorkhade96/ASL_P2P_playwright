// Emails the Allure run summary, with the single-file Allure report attached.
// Used by .github/workflows/daily-regression.yml; can be run locally to test the mail settings:
//   npm run allure:single && npm run report:email
//
// Settings (environment variables, or .env locally; in CI they come from repository secrets / variables):
//   SMTP_USER, SMTP_PASS   the account that sends the mail
//   SMTP_HOST, SMTP_PORT   optional; default smtp.office365.com and 587 (587 = STARTTLS, 465 = TLS)
//   REPORT_EMAIL_TO      recipients, comma-separated
//   REPORT_EMAIL_FROM    optional; defaults to SMTP_USER
//   RUN_URL              optional; link to the CI run (set by the workflow)
//
// Usage: node scripts/send-report-email.mjs [--dry-run] [reportDir] [resultsDir]
//   --dry-run   write the mail to <reportDir>/email-preview.html instead of sending it (no SMTP settings needed)
//   reportDir   single-file Allure report (default allure-report-single): reads summary.json, attaches index.html
//   resultsDir  Allure results (default allure-results): lists the failed tests in the mail
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

const root = path.resolve(import.meta.dirname, '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const [reportArg, resultsArg] = args.filter((a) => !a.startsWith('--'));
const reportDir = path.resolve(root, reportArg ?? 'allure-report-single');
const resultsDir = path.resolve(root, resultsArg ?? 'allure-results');

const env = (name) => (process.env[name] ?? '').trim();
const missing = ['SMTP_USER', 'SMTP_PASS', 'REPORT_EMAIL_TO'].filter((n) => !env(n));
if (missing.length && !dryRun) {
  const where = process.env.GITHUB_ACTIONS
    ? 'In GitHub: Settings → Secrets and variables → Actions. SMTP_USER and SMTP_PASS go on the Secrets tab, ' +
      'REPORT_EMAIL_TO on the Variables tab (a secret works too). Then re-run the failed job.'
    : 'Set them in .env (see .env.example).';
  console.error(`send-report-email: missing ${missing.join(', ')}. ${where}`);
  process.exit(1);
}

const summaryFile = path.join(reportDir, 'summary.json');
const reportFile = path.join(reportDir, 'index.html');
if (!fs.existsSync(summaryFile) || !fs.existsSync(reportFile)) {
  console.error(
    `send-report-email: no report in ${path.relative(root, reportDir)}; run "npm run allure:single" first.`,
  );
  process.exit(1);
}

const { stats, duration } = JSON.parse(fs.readFileSync(summaryFile, 'utf8'));
const problems = stats.failed + stats.broken;

// Failed and broken tests, with their browser, for the mail body.
const failures = [];
if (fs.existsSync(resultsDir)) {
  for (const name of fs.readdirSync(resultsDir)) {
    if (!name.endsWith('-result.json')) continue;
    const r = JSON.parse(fs.readFileSync(path.join(resultsDir, name), 'utf8'));
    if (r.status !== 'failed' && r.status !== 'broken') continue;
    const project = r.parameters?.find((p) => p.name === 'Project')?.value ?? '';
    const message = (r.statusDetails?.message ?? '').split('\n')[0].slice(0, 200);
    failures.push({ name: r.name, project, status: r.status, message });
  }
  failures.sort((a, b) => a.name.localeCompare(b.name) || a.project.localeCompare(b.project));
}

const escape = (s) =>
  String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const date = new Date().toLocaleDateString('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
const minutes = Math.round((duration ?? 0) / 600) / 100;
const verdict = problems === 0 ? `PASSED: ${stats.passed}/${stats.total}` : `FAILED: ${problems} of ${stats.total}`;
const subject = `[ASL P2P regression] ${verdict} (${date})`;
const runUrl = env('RUN_URL');
const baseUrl = env('BASE_URL') || 'https://p2p.dnt.publicvm.com';

const row = (label, value, colour = '#222') =>
  `<tr><td style="padding:4px 16px 4px 0;color:#555">${label}</td><td style="padding:4px 0;font-weight:600;color:${colour}">${value}</td></tr>`;

const failureRows = failures
  .map(
    (f) =>
      `<tr><td style="padding:4px 8px;border-bottom:1px solid #eee">${escape(f.name)}</td>` +
      `<td style="padding:4px 8px;border-bottom:1px solid #eee">${escape(f.project)}</td>` +
      `<td style="padding:4px 8px;border-bottom:1px solid #eee;color:#555">${escape(f.message)}</td></tr>`,
  )
  .join('');

const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#222">
<h2 style="margin:0 0 8px">ASL Procure-to-Payment: daily regression</h2>
<p style="margin:0 0 16px;font-size:16px;font-weight:600;color:${problems === 0 ? '#1a7f37' : '#cf222e'}">${verdict}</p>
<table style="border-collapse:collapse;margin-bottom:16px">
${row('Passed', stats.passed, '#1a7f37')}
${row('Failed', stats.failed, stats.failed ? '#cf222e' : '#222')}
${row('Broken', stats.broken, stats.broken ? '#cf222e' : '#222')}
${row('Skipped', stats.skipped)}
${row('Duration', `${minutes} min`)}
${row('Site', escape(baseUrl))}
</table>
${
  failures.length
    ? `<h3 style="margin:16px 0 8px">Failed tests</h3><table style="border-collapse:collapse;font-size:13px">
<tr><th align="left" style="padding:4px 8px">Test</th><th align="left" style="padding:4px 8px">Browser</th><th align="left" style="padding:4px 8px">Error</th></tr>
${failureRows}</table>`
    : ''
}
<p style="margin-top:16px">The full Allure report is attached (<b>allure-report.html</b>: download it, then open it in a browser).${
  runUrl
    ? ` Traces, videos and the per-browser reports are on the <a href="${escape(runUrl)}">GitHub Actions run</a>.`
    : ''
}</p>
</div>`;

const text = [
  subject,
  '',
  `Passed ${stats.passed}, failed ${stats.failed}, broken ${stats.broken}, skipped ${stats.skipped}, total ${stats.total}; ${minutes} min.`,
  ...failures.map((f) => `- ${f.name} [${f.project}]: ${f.message}`),
  '',
  'The full Allure report is attached (allure-report.html).',
  runUrl ? `Run: ${runUrl}` : '',
].join('\n');

if (dryRun) {
  const preview = path.join(reportDir, 'email-preview.html');
  fs.writeFileSync(
    preview,
    `<p><b>Subject:</b> ${escape(subject)}<br><b>To:</b> ${escape(env('REPORT_EMAIL_TO') || '(REPORT_EMAIL_TO not set)')}</p>${html}`,
  );
  console.log(`send-report-email: dry run, not sent. Preview: ${path.relative(root, preview)}`);
  process.exit(0);
}

const port = Number(env('SMTP_PORT') || 587);
const transporter = nodemailer.createTransport({
  host: env('SMTP_HOST') || 'smtp.office365.com',
  port,
  secure: port === 465,
  requireTLS: port === 587, // Microsoft 365 needs STARTTLS on 587
  auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
});

const info = await transporter.sendMail({
  from: env('REPORT_EMAIL_FROM') || env('SMTP_USER'),
  to: env('REPORT_EMAIL_TO'),
  subject,
  text,
  html,
  attachments: [{ filename: 'allure-report.html', path: reportFile, contentType: 'text/html' }],
});

console.log(`send-report-email: sent "${subject}" (${info.messageId}).`);
