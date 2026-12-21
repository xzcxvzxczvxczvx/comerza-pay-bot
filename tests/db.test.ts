import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

describe('openDatabase', () => {
  const openedPaths: string[] = [];

  afterEach(() => {
    for (const p of openedPaths) {
      try { rmSync(p, { force: true }); } catch {}
    }
    openedPaths.length = 0;
  });

  it('creates parent dir and opens db with correct pragmas and tables', async () => {
    const mod = await import('../src/db.js').catch(() => null);
    expect(mod, 'src/db.ts must exist (Plan 03)').not.toBeNull();

    const tmpPath = join(tmpdir(), randomUUID(), 'sub', 'test.db');
    openedPaths.push(tmpPath);

    const db = mod!.openDatabase(tmpPath);

    // File exists
    expect(existsSync(tmpPath)).toBe(true);

    // Pragmas (file-backed only)
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('synchronous', { simple: true })).toBe(1);

    // Tables
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[])
      .map(r => r.name);
    expect(tables).toContain('pending_prices');
    expect(tables).toContain('rate_limits');
    expect(tables).toContain('idempotency_records');

    db.close();
  });

  it('rate_limits has event-log shape (user_id, command, ts_ms) — no window_start/count', async () => {
    const mod = await import('../src/db.js');
    const db = mod.openDatabase(':memory:');
    const cols = (db.prepare("PRAGMA table_info(rate_limits)").all() as { name: string }[])
      .map(r => r.name);
    expect(cols).toEqual(expect.arrayContaining(['user_id', 'command', 'ts_ms']));
    expect(cols).not.toContain('window_start');
    expect(cols).not.toContain('count');
    db.close();
  });

  it('idempotency_records has audit columns', async () => {
    const mod = await import('../src/db.js');
    const db = mod.openDatabase(':memory:');
    const cols = (db.prepare("PRAGMA table_info(idempotency_records)").all() as { name: string }[])
      .map(r => r.name);
    expect(cols).toEqual(expect.arrayContaining([
      'idempotency_key', 'user_id', 'channel_id', 'amount_text', 'created_at_ms', 'comerza_url',
    ]));
    db.close();
  });

  it('creates lookup indexes for rate_limits and idempotency_records', async () => {
    const mod = await import('../src/db.js');
    const db = mod.openDatabase(':memory:');
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[])
      .map(r => r.name);
    expect(indexes).toContain('idx_rate_limits_lookup');
    expect(indexes).toContain('idx_idempotency_lookup');
    db.close();
  });

  it('does not throw for :memory: (no WAL assertion)', async () => {
    const mod = await import('../src/db.js');
    expect(() => {
      const db = mod.openDatabase(':memory:');
      db.close();
    }).not.toThrow();
  });

  it('is idempotent — re-opening same path does not throw and yields the new schema', async () => {
    const mod = await import('../src/db.js').catch(() => null);
    expect(mod, 'src/db.ts must exist (Plan 03)').not.toBeNull();

    const tmpPath = join(tmpdir(), randomUUID(), 'idempotent.db');
    openedPaths.push(tmpPath);

    const db1 = mod!.openDatabase(tmpPath);
    db1.close();

    // Second open must not throw — DROP+CREATE is re-runnable
    const db2 = mod!.openDatabase(tmpPath);

    const tables = (db2.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[])
      .map(r => r.name);
    expect(tables).toContain('pending_prices');
    expect(tables).toContain('rate_limits');
    expect(tables).toContain('idempotency_records');

    // New shape after re-open
    const rlCols = (db2.prepare("PRAGMA table_info(rate_limits)").all() as { name: string }[])
      .map(r => r.name);
    expect(rlCols).toContain('ts_ms');
    expect(rlCols).not.toContain('window_start');

    const idCols = (db2.prepare("PRAGMA table_info(idempotency_records)").all() as { name: string }[])
      .map(r => r.name);
    expect(idCols).toContain('user_id');
    expect(idCols).toContain('channel_id');
    expect(idCols).toContain('amount_text');

    db2.close();
  });
});
