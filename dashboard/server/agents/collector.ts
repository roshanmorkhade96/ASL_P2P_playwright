// Reads the hook's spool files (.dashboard/events/*.jsonl) into SQLite and rebuilds the affected sessions.
// - Offsets per file are stored, so a restart resumes exactly where it stopped; only whole lines are consumed.
// - Duplicate events (same id) are ignored; malformed lines go to ingest_error instead of being dropped silently.
// - Ingest never touches the hook: if the dashboard is down, events wait in the spool.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { LiveUpdate } from '../../shared/types.ts';
import type { Db } from '../db/index.ts';
import { rebuildSession } from './projector.ts';
import { toEventRow, validateRecord, type SpoolRecord } from './records.ts';

const FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;
const MAX_CHUNK = 8 * 1024 * 1024;

export class EventCollector extends EventEmitter<{ update: [LiveUpdate] }> {
  readonly spoolDir: string;
  private readonly db: Db;
  private timer: NodeJS.Timeout | null = null;
  private watcher: fs.FSWatcher | null = null;
  private busy = false;
  lastIngestAt: string | null = null;
  lastError: string | null = null;

  constructor(db: Db, spoolDir: string) {
    super();
    this.db = db;
    this.spoolDir = spoolDir;
  }

  /** Poll every `intervalMs`, and also react to file-system notifications where they work. */
  start(intervalMs = 1500): void {
    this.ingest();
    this.timer = setInterval(() => this.ingest(), intervalMs);
    this.timer.unref();
    try {
      fs.mkdirSync(this.spoolDir, { recursive: true });
      this.watcher = fs.watch(this.spoolDir, () => this.ingest());
      this.watcher.on('error', () => this.watcher?.close());
    } catch {
      this.watcher = null; // polling still works
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.watcher?.close();
  }

  /** Read whatever is new. Returns the number of new events. Safe to call at any time. */
  ingest(): number {
    if (this.busy) return 0;
    this.busy = true;
    try {
      return this.ingestAll();
    } catch (err) {
      this.lastError = (err as Error).message.split('\n')[0].slice(0, 300);
      return 0;
    } finally {
      this.busy = false;
    }
  }

  private ingestAll(): number {
    if (!fs.existsSync(this.spoolDir)) return 0;
    const files = fs
      .readdirSync(this.spoolDir)
      .filter((f) => FILE.test(f))
      .sort();
    const sessions = new Set<string>();
    const types = new Set<string>();
    let inserted = 0;

    const offsets = new Map(
      (this.db.prepare('SELECT file, offset FROM spool_offset').all() as { file: string; offset: number }[]).map(
        (r) => [r.file, r.offset],
      ),
    );
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO agent_event (event_id, seq, ts, received_at, session_id, agent_id, agent_type, agent_name, hook_event,
         tool_name, tool_use_id, event_type, status, duration_ms, jira_issue_id, input_summary, output_summary, artifact_path,
         error_message, git_commit_sha, pull_request_url, branch, details_json, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'hook')`,
    );
    const saveOffset = this.db.prepare(
      `INSERT INTO spool_offset (file, offset, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (file) DO UPDATE SET offset = excluded.offset, updated_at = excluded.updated_at`,
    );
    const logError = this.db.prepare('INSERT INTO ingest_error (file, line_no, error, at) VALUES (?, NULL, ?, ?)');
    let seq = (this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM agent_event').get() as { s: number }).s;

    for (const file of files) {
      const full = path.join(this.spoolDir, file);
      const size = fs.statSync(full).size;
      let offset = offsets.get(file) ?? 0;
      if (size < offset) offset = 0; // the file was replaced: read it again (duplicates are ignored by id)
      if (size === offset) continue;

      const length = Math.min(size - offset, MAX_CHUNK);
      const buf = Buffer.alloc(length);
      const fd = fs.openSync(full, 'r');
      try {
        fs.readSync(fd, buf, 0, length, offset);
      } finally {
        fs.closeSync(fd);
      }
      const lastNewline = buf.lastIndexOf(0x0a);
      if (lastNewline < 0) {
        if (length === MAX_CHUNK) {
          // A single line larger than the chunk cannot be a valid record: skip past it.
          logError.run(
            file,
            `line at byte ${offset} is larger than ${MAX_CHUNK} bytes; skipped`,
            new Date().toISOString(),
          );
          saveOffset.run(file, offset + length, new Date().toISOString());
        }
        continue; // an incomplete last line: wait for the rest
      }
      const text = buf.subarray(0, lastNewline + 1).toString('utf8');
      const now = new Date().toISOString();

      this.db.exec('BEGIN');
      try {
        let pos = offset;
        for (const line of text.split('\n')) {
          const at = pos;
          pos += Buffer.byteLength(line, 'utf8') + 1;
          if (!line.trim()) continue;
          let rec: unknown;
          try {
            rec = JSON.parse(line);
          } catch {
            logError.run(file, `byte ${at}: not valid JSON`, now);
            continue;
          }
          const problem = validateRecord(rec);
          if (problem) {
            logError.run(file, `byte ${at}: ${problem}`, now);
            continue;
          }
          const row = toEventRow(rec as SpoolRecord);
          const res = insert.run(
            row.event_id,
            seq + 1,
            row.ts,
            now,
            row.session_id,
            row.agent_id,
            row.agent_type,
            row.agent_type,
            row.hook_event,
            row.tool_name,
            row.tool_use_id,
            row.event_type,
            row.status,
            row.duration_ms,
            row.jira_issue_id,
            row.input_summary,
            row.output_summary,
            row.artifact_path,
            row.error_message,
            row.git_commit_sha,
            row.pull_request_url,
            row.branch,
            row.details_json,
          );
          if (res.changes === 1) {
            seq++;
            inserted++;
            sessions.add(row.session_id);
            types.add(row.event_type);
          }
        }
        saveOffset.run(file, offset + lastNewline + 1, now);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }

    for (const s of sessions) rebuildSession(this.db, s);
    this.lastIngestAt = new Date().toISOString();
    this.lastError = null;
    if (inserted) this.emit('update', { seq, sessions: [...sessions], eventTypes: [...types], at: this.lastIngestAt });
    return inserted;
  }
}
