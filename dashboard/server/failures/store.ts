// Keeps failure_signature in step with test_result: every failed or broken result points at the signature of its
// error, and each signature's counts and first/last seen come from the results that point at it. Recomputed in full
// (failed results are few), so rule changes and re-ingested runs never leave stale counts behind.
import type { Db } from '../db/index.ts';
import { classify, fingerprint } from './classify.ts';

interface FailedRow {
  result_id: number;
  error_message: string | null;
  error_stack: string | null;
}

export function refreshSignatures(db: Db): { results: number; signatures: number } {
  const rows = db
    .prepare(
      `SELECT result_id, error_message, error_stack FROM test_result WHERE status IN ('failed','broken') ORDER BY result_id`,
    )
    .all() as unknown as FailedRow[];
  db.exec('BEGIN');
  try {
    db.exec(`UPDATE test_result SET signature_id = NULL WHERE signature_id IS NOT NULL`);
    const find = db.prepare('SELECT signature_id FROM failure_signature WHERE fingerprint = ?');
    const insert = db.prepare(
      `INSERT INTO failure_signature (fingerprint, category, rule, sample_message, first_seen, last_seen, occurrences)
       VALUES (?, ?, ?, ?, '', '', 0)`,
    );
    const update = db.prepare(
      'UPDATE failure_signature SET category = ?, rule = ?, sample_message = ? WHERE signature_id = ?',
    );
    const link = db.prepare('UPDATE test_result SET signature_id = ? WHERE result_id = ?');
    for (const r of rows) {
      const { category, rule } = classify(r.error_message, r.error_stack);
      const fp = fingerprint(category, r.error_message, r.error_stack);
      const sample = r.error_message?.slice(0, 500) ?? null;
      const existing = find.get(fp) as { signature_id: number } | undefined;
      let id: number;
      if (existing) {
        id = existing.signature_id;
        update.run(category, rule, sample, id);
      } else id = Number(insert.run(fp, category, rule, sample).lastInsertRowid);
      link.run(id, r.result_id);
    }
    db.exec(`DELETE FROM failure_signature WHERE signature_id NOT IN
               (SELECT signature_id FROM test_result WHERE signature_id IS NOT NULL)`);
    db.exec(`UPDATE failure_signature SET
       occurrences = (SELECT COUNT(*) FROM test_result t WHERE t.signature_id = failure_signature.signature_id),
       first_seen = (SELECT MIN(COALESCE(r.started_at, r.ingested_at)) FROM test_result t JOIN test_run r ON r.run_id = t.run_id
                     WHERE t.signature_id = failure_signature.signature_id),
       last_seen = (SELECT MAX(COALESCE(r.started_at, r.ingested_at)) FROM test_result t JOIN test_run r ON r.run_id = t.run_id
                    WHERE t.signature_id = failure_signature.signature_id)`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const n = (db.prepare('SELECT COUNT(*) AS n FROM failure_signature').get() as { n: number }).n;
  return { results: rows.length, signatures: n };
}
