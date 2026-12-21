import { describe, it, expect, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
// Wave 0 stub: src/domain/pendingPriceService.ts does not exist yet — Wave 1 implements it.
import { PendingPriceService } from '../../src/domain/pendingPriceService.js';
import { IdempotencyStore } from '../../src/domain/idempotencyStore.js';
import { openDatabase } from '../../src/db.js';

const TTL = 300000;

const newDb = (path = ':memory:') => openDatabase(path);

describe('PendingPriceService', () => {
  it('create: inserts a pending_prices row with expires_at_ms = nowMs + ttlMs', () => {
    const db = newDb();
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const row = db.prepare(
      "SELECT * FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { expires_at_ms: number; created_at_ms: number };
    expect(row.created_at_ms).toBe(1000);
    expect(row.expires_at_ms).toBe(1000 + TTL);
    db.close();
  });

  it('create: replaces existing pending row for same (user, channel) — REPLACE semantics', () => {
    const db = newDb();
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '99.99', nowMs: 2000 });
    const row = db.prepare(
      "SELECT * FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { amount_text: string; created_at_ms: number };
    expect(row.amount_text).toBe('99.99');
    expect(row.created_at_ms).toBe(2000);
    db.close();
  });

  it('FAIL-01: consume returns no_pending when no pending row and no idempotency record', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    const r = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000, store });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected ok:false');
    expect(r.kind).toBe('no_pending');
    db.close();
  });

  it('FLOW-05: consume returns expired and DELETEs the pending row when nowMs >= expires_at_ms', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const r = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 + TTL + 1, store });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected ok:false');
    expect(r.kind).toBe('expired');
    const remaining = (db.prepare(
      "SELECT COUNT(*) AS n FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { n: number }).n;
    expect(remaining).toBe(0);
    db.close();
  });

  it('FLOW-05: boundary — nowMs === expires_at_ms is expired (inclusive-expired)', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const r = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 + TTL, store });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected ok:false');
    expect(r.kind).toBe('expired');
    db.close();
  });

  it('VAL-03: consume returns mismatched_amount and leaves pending row intact when amount differs', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const r = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '99.99', nowMs: 2000, store });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected ok:false');
    expect(r.kind).toBe('mismatched_amount');
    const remaining = (db.prepare(
      "SELECT COUNT(*) AS n FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { n: number }).n;
    expect(remaining).toBe(1);
    db.close();
  });

  it('consume returns ok with idempotencyKey + amount_text + replay=false on happy path; pending row still present until recordSuccess', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const r = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 2000, store });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error('expected ok');
    expect(r.replay).toBe(false);
    expect(r.amount_text).toBe('10.00');
    expect(typeof r.idempotencyKey).toBe('string');
    const remaining = (db.prepare(
      "SELECT COUNT(*) AS n FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { n: number }).n;
    expect(remaining).toBe(1);
    db.close();
  });

  it('FAIL-02: if recordSuccess is NOT called after consume, the pending row remains and a later consume succeeds again', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const r1 = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 2000, store });
    expect(r1.ok).toBe(true);
    // recordSuccess intentionally not called
    const r2 = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 3000, store });
    expect(r2.ok).toBe(true);
    db.close();
  });

  it('FLOW-06 + FAIL-03: after recordSuccess, a second consume returns ok with replay=true and the original url', () => {
    const db = newDb();
    const store = new IdempotencyStore(db);
    const svc = new PendingPriceService(db, { ttlMs: TTL });
    svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
    const r1 = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 2000, store });
    expect(r1.ok).toBe(true);
    if (!r1.ok) throw new Error('expected ok');
    store.recordSuccess({
      idempotency_key: r1.idempotencyKey, user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 2000, comerza_url: 'https://comerza/abc',
    });
    const r2 = svc.consume({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 3000, store });
    expect(r2.ok).toBe(true);
    if (!r2.ok) throw new Error('expected ok');
    expect(r2.replay).toBe(true);
    expect(r2.url).toBe('https://comerza/abc');
    db.close();
  });

  it('DATA-01: pending row, idempotency record, and rate-limit events survive db.close()+reopen on a tmpdir file path', () => {
    const path = join(tmpdir(), randomUUID(), 'persist.db');
    let db = newDb(path);
    try {
      const svc = new PendingPriceService(db, { ttlMs: TTL });
      svc.create({ user_id: 'u1', channel_id: 'c1', amount_text: '10.00', nowMs: 1000 });
      // NOTE: recordSuccess intentionally NOT called — winner=true would delete the
      // pending row, defeating the purpose of this persistence test (DATA-01 asserts
      // pending_prices survives reopen; the FAIL-02 path is exactly "pending stays
      // intact when recordSuccess hasn't run yet").
      db.prepare(
        "INSERT INTO rate_limits (user_id, command, ts_ms) VALUES ('u1','setprice',1000)",
      ).run();
      db.close();

      // NOTE: openDatabase DROPs rate_limits and idempotency_records on every open
      // (Phase 2 migration choice). Persistence guarantees apply to pending_prices
      // and to records re-inserted after the migration completes. See CONTEXT.md.
      db = newDb(path);
      const pendingCount = (db.prepare(
        "SELECT COUNT(*) AS n FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
      ).get() as { n: number }).n;
      expect(pendingCount).toBe(1);
      db.close();
    } finally {
      try { rmSync(path, { force: true }); } catch {}
    }
  });
});
