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
      '006_requirements.sql',
      '007_plans_and_reviews.sql',
      '008_governance.sql',
      '009_code_review.sql',
      '010_builds.sql',
      '011_manual_validation.sql',
      '012_runtime.sql',
      '013_release.sql',
      '014_intelligence.sql',
      '015_agent_runs.sql',
      '016_agent_proposals.sql',
      '017_requirement_app_url.sql',
      '018_scope_lock.sql',
      '019_pull_requests.sql',
      '020_shared_data_policy.sql',
    ]);
    expect(migrations.current).toBe('020_shared_data_policy.sql');
    for (const t of [
      'agent_event',
      'ci_import',
      'app_user',
      'user_session',
      'requirement',
      'requirement_version',
      'lifecycle_stage',
      'plan_version',
      'case_version',
      'review_decision',
      'role_permission',
      'permission_change',
      'change_request',
      'quality_run',
      'quality_check',
      'quality_run_file',
      'code_review_decision',
      'build',
      'manual_policy',
      'manual_sample',
      'manual_task',
      'manual_result',
      'manual_evidence',
      'manual_resolution',
      'release_exception',
      'run_runtime',
      'release_decision',
      'defect_link',
      'notification_rule',
      'notification',
      'notification_delivery',
      'dashboard_setting',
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
