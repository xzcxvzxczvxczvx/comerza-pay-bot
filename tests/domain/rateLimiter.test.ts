import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
// Wave 0 stub: src/domain/rateLimiter.ts does not exist yet — Wave 1 implements it.
import { RateLimiter } from '../../src/domain/rateLimiter.js';
import { openDatabase } from '../../src/db.js';

let db: Database.Database;

beforeEach(() => {
  db = openDatabase(':memory:');
});

afterEach(() => {
  db.close();
});

describe('RateLimiter', () => {
  it('ABUSE-01: allows up to maxCount calls within window for /setprice', () => {
    const rl = new RateLimiter(db, { maxCount: 3, windowMs: 60000 });
    expect(rl.check('user1', 'setprice', 1000).ok).toBe(true);
    expect(rl.check('user1', 'setprice', 2000).ok).toBe(true);
    expect(rl.check('user1', 'setprice', 3000).ok).toBe(true);
  });

  it('ABUSE-01: rejects (max+1)th call with kind rate_limited', () => {
    const rl = new RateLimiter(db, { maxCount: 2, windowMs: 60000 });
    rl.check('user1', 'setprice', 1000);
    rl.check('user1', 'setprice', 2000);
    const r = rl.check('user1', 'setprice', 3000);
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected ok:false');
    expect(r.kind).toBe('rate_limited');
  });

  it('ABUSE-01: allows new call once oldest event ages out of window', () => {
    const rl = new RateLimiter(db, { maxCount: 2, windowMs: 60000 });
    rl.check('user1', 'setprice', 1000);
    rl.check('user1', 'setprice', 2000);
    // Now > 60s after the first event
    const r = rl.check('user1', 'setprice', 1000 + 60001);
    expect(r.ok).toBe(true);
  });

  it('ABUSE-02: /setprice and /confirmprice maintain independent buckets for same user', () => {
    const rl = new RateLimiter(db, { maxCount: 1, windowMs: 60000 });
    expect(rl.check('user1', 'setprice', 1000).ok).toBe(true);
    expect(rl.check('user1', 'confirmprice', 1000).ok).toBe(true);
  });

  it('ABUSE-02: different users do not share a bucket', () => {
    const rl = new RateLimiter(db, { maxCount: 1, windowMs: 60000 });
    expect(rl.check('user1', 'setprice', 1000).ok).toBe(true);
    expect(rl.check('user2', 'setprice', 1000).ok).toBe(true);
  });

  it('does not insert a new event when rejecting (count must not grow on reject)', () => {
    const rl = new RateLimiter(db, { maxCount: 1, windowMs: 60000 });
    rl.check('user1', 'setprice', 1000);
    rl.check('user1', 'setprice', 2000); // rejected
    rl.check('user1', 'setprice', 3000); // rejected
    const count = (db.prepare(
      "SELECT COUNT(*) AS n FROM rate_limits WHERE user_id='user1' AND command='setprice'",
    ).get() as { n: number }).n;
    expect(count).toBe(1);
  });

  it('opportunistic cleanup: old events outside window are deleted on check', () => {
    const rl = new RateLimiter(db, { maxCount: 5, windowMs: 60000 });
    rl.check('user1', 'setprice', 1000);
    rl.check('user1', 'setprice', 2000);
    // Far in the future — old events should be cleaned up
    rl.check('user1', 'setprice', 1_000_000);
    const count = (db.prepare(
      "SELECT COUNT(*) AS n FROM rate_limits WHERE user_id='user1' AND command='setprice'",
    ).get() as { n: number }).n;
    expect(count).toBe(1);
  });
});
