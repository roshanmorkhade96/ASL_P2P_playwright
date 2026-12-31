import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS_DIR = path.join(import.meta.dirname, 'migrations');

export type Db = DatabaseSync;

export interface MigrationResult {
  applied: string[];
  current: string | null;
}

/** Open (or create) the database and apply any pending migrations. `:memory:` is fine for tests. */
export function openDb(file: string, migrationsDir = MIGRATIONS_DIR): { db: Db; migrations: MigrationResult } {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  return { db, migrations: migrate(db, migrationsDir) };
}

/** Apply every `NNN_name.sql` not yet recorded, in order, each in its own transaction. */
export function migrate(db: Db, dir = MIGRATIONS_DIR): MigrationResult {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set(
    (db.prepare('SELECT name FROM schema_migrations').all() as { name: string }[]).map((r) => r.name),
  );
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_-]+\.sql$/.test(f))
    .sort();
  const applied: string[] = [];
  for (const name of files) {
    if (done.has(name)) continue;
    const sql = fs.readFileSync(path.join(dir, name), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${name} failed: ${(err as Error).message}`, { cause: err });
    }
    applied.push(name);
  }
  const last = db.prepare('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1').get() as
    { name: string } | undefined;
  return { applied, current: last?.name ?? null };
}
