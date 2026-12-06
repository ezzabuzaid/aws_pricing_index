import { DatabaseSync } from 'node:sqlite';

export function openDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

// Bulk rebuild: no rollback journal (a failed build is simply re-run), so dirty
// pages spill straight to the db file — peak disk ≈ final size, not ~2× with WAL.
export function applyBulkLoadPragmas(db: DatabaseSync): void {
  db.exec('PRAGMA journal_mode = OFF');
  db.exec('PRAGMA synchronous = OFF');
}
