import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrate, openDb } from '../server/db/index.ts';

const tables = (db: ReturnType<typeof openDb>['db']) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);

describe('database migrations', () => {
  it('creates the full schema on a new database', () => {
    const { db, migrations } = openDb(':memory:');
    expect(migrations.applied).toEqual([
      '001_init.sql',
      '002_agent_ingest.sql',
      '003_test_runs.sql',
      '004_github_jira.sql',
      '005_ci_import.sql',
    ]);
    expect(migrations.current).toBe('005_ci_import.sql');
    for (const t of [
      'agent_event',
      'ci_import',
      'workflow',
      'agent_execution',
      'tool_execution',
      'artifact',
      'approval',
      'test_run',
      'test_result',
      'report_artifact',
      'failure_signature',
      'git_commit',
      'pull_request',
      'jira_issue',
      'audit_event',
      'integration_status',
      'spool_offset',
      'ingest_error',
      'test_attempt',
      'dashboard_run',
    ])
      expect(tables(db)).toContain(t);
    db.close();
  });

  it('is idempotent: a second run applies nothing', () => {
    const { db } = openDb(':memory:');
    expect(migrate(db).applied).toEqual([]);
    db.close();
  });

  it('persists to a file and reopens without re-applying', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-db-')), 'nested', 'qa.db');
    const first = openDb(file);
    first.db
      .prepare(
        "INSERT INTO audit_event (ts, action, actor, actor_kind, source) VALUES ('t', 'a', 'x', 'human', 'dashboard')",
      )
      .run();
    first.db.close();
    const second = openDb(file);
    expect(second.migrations.applied).toEqual([]);
    expect(second.db.prepare('SELECT COUNT(*) AS n FROM audit_event').get()).toEqual({ n: 1 });
    second.db.close();
  });

  it('rolls back a failing migration and reports which one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-mig-'));
    fs.writeFileSync(path.join(dir, '001_ok.sql'), 'CREATE TABLE a (x INTEGER);');
    fs.writeFileSync(path.join(dir, '002_bad.sql'), 'CREATE TABLE b (x INTEGER); CREATE TABLE broken (;');
    const { db } = openDb(':memory:', fs.mkdtempSync(path.join(os.tmpdir(), 'qa-empty-')));
    expect(() => migrate(db, dir)).toThrow(/002_bad\.sql/);
    const done = (db.prepare('SELECT name FROM schema_migrations').all() as { name: string }[]).map((r) => r.name);
    expect(done).toEqual(['001_ok.sql']); // the good one stays applied
    expect(tables(db)).toContain('a');
    expect(tables(db)).not.toContain('b'); // the bad one's first statement was rolled back
    db.close();
  });

  it('enforces the event_id uniqueness used for de-duplication', () => {
    const { db } = openDb(':memory:');
    const insert = db.prepare(
      "INSERT OR IGNORE INTO agent_event (event_id, event_type, ts, received_at) VALUES (?, 'agent_started', '2026-12-16T00:00:00.000Z', 'now')",
    );
    expect(insert.run('e1').changes).toBe(1);
    expect(insert.run('e1').changes).toBe(0);
    db.close();
  });
});
