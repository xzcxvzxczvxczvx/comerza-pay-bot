import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** Open a SQLite database at dbPath. Creates parent dir if missing.
 *  Asserts WAL/foreign_keys/synchronous pragmas every boot.
 *  Phase 2: DROPs+CREATEs rate_limits (event-log shape) and
 *  idempotency_records (audit-extended), preserves pending_prices. */
export function openDatabase(dbPath: string): Database.Database {
  const isMemory = dbPath === ':memory:';
  let absolute = dbPath;
  if (!isMemory) {
    absolute = resolve(dbPath);
    mkdirSync(dirname(absolute), { recursive: true });
  }
  const db = new Database(absolute);
  // For ':memory:' SQLite silently ignores WAL request (returns 'memory'); no throw.
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');
  db.exec(`
    DROP TABLE IF EXISTS rate_limits;
    DROP TABLE IF EXISTS idempotency_records;
    CREATE TABLE IF NOT EXISTS pending_prices (
      user_id          TEXT    NOT NULL,
      channel_id       TEXT    NOT NULL,
      amount_text      TEXT    NOT NULL,
      created_at_ms    INTEGER NOT NULL,
      expires_at_ms    INTEGER NOT NULL,
      PRIMARY KEY (user_id, channel_id)
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      user_id  TEXT    NOT NULL,
      command  TEXT    NOT NULL,
      ts_ms    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON rate_limits (user_id, command, ts_ms);
    CREATE TABLE IF NOT EXISTS idempotency_records (
      idempotency_key TEXT    PRIMARY KEY,
      user_id         TEXT    NOT NULL,
      channel_id      TEXT    NOT NULL,
      amount_text     TEXT    NOT NULL,
      created_at_ms   INTEGER NOT NULL,
      comerza_url     TEXT    NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_idempotency_lookup ON idempotency_records (user_id, channel_id, amount_text, created_at_ms);
    CREATE TABLE IF NOT EXISTS payment_watch (
      provider        TEXT    NOT NULL,
      provider_ref    TEXT    NOT NULL,
      idempotency_key TEXT    NOT NULL,
      user_id         TEXT    NOT NULL,
      channel_id      TEXT    NOT NULL,
      amount_text     TEXT    NOT NULL,
      status          TEXT    NOT NULL DEFAULT 'pending',
      created_at_ms   INTEGER NOT NULL,
      notified_at_ms  INTEGER,
      PRIMARY KEY (provider, provider_ref)
    );
    CREATE INDEX IF NOT EXISTS idx_payment_watch_status ON payment_watch (status, created_at_ms);
  `);
  return db;
}
