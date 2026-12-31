// Entry point: `npm run dashboard` (built UI) or `npm run dashboard:dev` (with Vite). Local only by default.
import path from 'node:path';
import { createApp } from './app.ts';
import { createReportsApp } from './reports-app.ts';
import { loadEnv, readConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { TestLister } from './repo/test-list.ts';
import { EventCollector } from './agents/collector.ts';
import { RunIngestor } from './runs/ingest.ts';

loadEnv();
const config = readConfig();
const { db, migrations } = openDb(config.dbFile);
if (migrations.applied.length) console.log(`[dashboard] applied migrations: ${migrations.applied.join(', ')}`);

// The listing is kept in .dashboard/ (git-ignored) so a restart with unchanged tests does not start Playwright.
const lister = new TestLister(config.repoRoot, path.join(config.repoRoot, '.dashboard', 'test-list.json'));
// Warm the test list in the background; requests that arrive first simply wait for it.
lister
  .get()
  .catch((err: unknown) => console.warn(`[dashboard] test list unavailable: ${(err as Error).message.split('\n')[0]}`));

// Agent events written by .claude/hooks/agent-events.mjs.
const collector = new EventCollector(db, path.join(config.repoRoot, '.dashboard', 'events'));
collector.start();

// Run history: snapshots allure-results/ after each run (the next run clears it).
const ingestor = new RunIngestor(db, config.repoRoot);
ingestor.start();

const app = createApp({
  config,
  db,
  migration: migrations.current,
  lister,
  collector,
  ingestor,
  notificationScan: process.env.DASHBOARD_NOTIFICATIONS !== 'off',
  ciAutoSync: true,
  webDist: process.env.DASHBOARD_NO_STATIC ? null : path.resolve(import.meta.dirname, '..', 'dist'),
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[dashboard] QA Command Center on http://${config.host === '::1' ? '[::1]' : config.host}:${config.port}`,
  );
  console.log(`[dashboard] database ${path.relative(config.repoRoot, config.dbFile)}`);
});
// Generated HTML reports on their own port (own origin). If it cannot start, the dashboard still runs.
const reports = config.reportsPort
  ? createReportsApp({ root: config.repoRoot, host: config.host, token: config.token }).listen(
      config.reportsPort,
      config.host,
      () =>
        console.log(
          `[dashboard] reports on http://${config.host === '::1' ? '[::1]' : config.host}:${config.reportsPort}`,
        ),
    )
  : null;
reports?.on('error', (err) => {
  console.warn(`[dashboard] reports server not started (${err.message}); set DASHBOARD_REPORTS_PORT to a free port`);
});

server.on('error', (err) => {
  console.error(`[dashboard] could not start: ${err.message}`);
  process.exit(1);
});

const stop = () => {
  collector.stop();
  ingestor.stop();
  server.closeAllConnections();
  reports?.closeAllConnections();
  reports?.close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
