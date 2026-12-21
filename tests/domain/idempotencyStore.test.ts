import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
// Wave 0 stub: src/domain/idempotencyStore.ts does not exist yet — Wave 1 implements it.
import { IdempotencyStore } from '../../src/domain/idempotencyStore.js';
import { openDatabase } from '../../src/db.js';

let db: Database.Database;

beforeEach(() => {
  db = openDatabase(':memory:');
});

afterEach(() => {
  db.close();
});

describe('IdempotencyStore', () => {
  it('ABUSE-03: first recordSuccess returns winner=true with the inserted url', () => {
    const store = new IdempotencyStore(db);
    const r = store.recordSuccess({
      idempotency_key: 'k1',
      user_id: 'u1',
      channel_id: 'c1',
      amount_text: '10.00',
      created_at_ms: 1000,
      comerza_url: 'https://comerza/abc',
    });
    expect(r.winner).toBe(true);
    expect(r.url).toBe('https://comerza/abc');
  });

  it('ABUSE-03: second recordSuccess for same idempotency_key returns winner=false with the original url', () => {
    const store = new IdempotencyStore(db);
    store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 1000, comerza_url: 'https://comerza/first',
    });
    const r = store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 2000, comerza_url: 'https://comerza/second',
    });
    expect(r.winner).toBe(false);
    expect(r.url).toBe('https://comerza/first');
  });

  it('ABUSE-03: changes()===0 path returns the persisted comerza_url, not the duplicate-attempted one', () => {
    const store = new IdempotencyStore(db);
    store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 1000, comerza_url: 'https://comerza/winner',
    });
    const r = store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 2000, comerza_url: 'https://comerza/loser',
    });
    expect(r.url).not.toBe('https://comerza/loser');
    expect(r.url).toBe('https://comerza/winner');
  });

  it('FAIL-03: findByLookup(user_id, channel_id, amount_text) returns latest comerza_url after success', () => {
    const store = new IdempotencyStore(db);
    store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 1000, comerza_url: 'https://comerza/abc',
    });
    const url = store.findByLookup('u1', 'c1', '10.00');
    expect(url).toBe('https://comerza/abc');
  });

  it('FAIL-03: findByLookup returns null when no record matches', () => {
    const store = new IdempotencyStore(db);
    expect(store.findByLookup('u1', 'c1', '10.00')).toBeNull();
  });

  it('recordSuccess deletes the matching pending_prices row when winner=true', () => {
    db.prepare(
      "INSERT INTO pending_prices (user_id, channel_id, amount_text, created_at_ms, expires_at_ms) VALUES ('u1','c1','10.00',500,1000000)",
    ).run();
    const store = new IdempotencyStore(db);
    store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 1000, comerza_url: 'https://comerza/x',
    });
    const remaining = (db.prepare(
      "SELECT COUNT(*) AS n FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { n: number }).n;
    expect(remaining).toBe(0);
  });

  it('recordSuccess does NOT delete pending_prices row when winner=false (race lost)', () => {
    db.prepare(
      "INSERT INTO pending_prices (user_id, channel_id, amount_text, created_at_ms, expires_at_ms) VALUES ('u1','c1','10.00',500,1000000)",
    ).run();
    const store = new IdempotencyStore(db);
    store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 1000, comerza_url: 'https://comerza/winner',
    });
    // Re-insert pending row to simulate the lost-race case
    db.prepare(
      "INSERT OR REPLACE INTO pending_prices (user_id, channel_id, amount_text, created_at_ms, expires_at_ms) VALUES ('u1','c1','10.00',500,1000000)",
    ).run();
    store.recordSuccess({
      idempotency_key: 'k1', user_id: 'u1', channel_id: 'c1',
      amount_text: '10.00', created_at_ms: 2000, comerza_url: 'https://comerza/loser',
    });
    const remaining = (db.prepare(
      "SELECT COUNT(*) AS n FROM pending_prices WHERE user_id='u1' AND channel_id='c1'",
    ).get() as { n: number }).n;
    expect(remaining).toBe(1);
  });
});
