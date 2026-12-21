import type Database from 'better-sqlite3';

/**
 * Per-user, per-command sliding-window rate limiter backed by the
 * `rate_limits` event-log table (user_id, command, ts_ms).
 *
 * On each check():
 *   1. DELETE events older than (nowMs - windowMs)  — opportunistic cleanup
 *   2. SELECT COUNT(*) of events still within the window
 *   3. If count >= maxCount → reject WITHOUT inserting
 *      Else → INSERT a new event at nowMs and accept
 *
 * All three statements run inside a single BEGIN IMMEDIATE transaction via
 * `db.transaction(fn).immediate` so concurrent checks cannot race past the
 * count gate (RESEARCH.md Pattern 1; Anti-Pattern: do NOT use db.exec('BEGIN IMMEDIATE')).
 */

export type RateLimitResult = { ok: true } | { ok: false; kind: 'rate_limited' };

export interface RateLimiterOptions {
  windowMs: number;
  maxCount: number;
}

export class RateLimiter {
  private readonly checkAndInsert: (
    userId: string,
    command: string,
    nowMs: number,
  ) => RateLimitResult;

  constructor(db: Database.Database, options: RateLimiterOptions) {
    const { windowMs, maxCount } = options;

    const del = db.prepare(
      'DELETE FROM rate_limits WHERE user_id=? AND command=? AND ts_ms<?',
    );
    const count = db.prepare(
      'SELECT COUNT(*) AS cnt FROM rate_limits WHERE user_id=? AND command=? AND ts_ms>=?',
    );
    const ins = db.prepare(
      'INSERT INTO rate_limits (user_id, command, ts_ms) VALUES (?,?,?)',
    );

    // BEGIN IMMEDIATE via .immediate — see RESEARCH.md Pattern 1.
    // Note: cutoff = nowMs - windowMs may be negative for tests with small
    // nowMs values; SQLite handles negative INTEGERs fine.
    this.checkAndInsert = db.transaction(
      (userId: string, command: string, nowMs: number): RateLimitResult => {
        const cutoff = nowMs - windowMs;
        del.run(userId, command, cutoff);
        const row = count.get(userId, command, cutoff) as { cnt: number };
        if (row.cnt >= maxCount) {
          return { ok: false, kind: 'rate_limited' };
        }
        ins.run(userId, command, nowMs);
        return { ok: true };
      },
    ).immediate;
  }

  /**
   * Check whether (userId, command) may proceed at nowMs.
   * Sync — nowMs is injected by the caller (do not call Date.now() here).
   */
  check(userId: string, command: string, nowMs: number): RateLimitResult {
    return this.checkAndInsert(userId, command, nowMs);
  }
}
