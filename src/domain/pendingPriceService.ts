import type Database from 'better-sqlite3';
import { IdempotencyStore, buildIdempotencyKey } from './idempotencyStore.js';

/**
 * PendingPriceService — central Phase 2 module owning the /setprice → /confirmprice
 * state machine. Composes IdempotencyStore for the FAIL-03 re-reply path.
 *
 * Requirements covered:
 *   DATA-01 (persistence — pending_prices survives reopen)
 *   DATA-02 (atomic confirm flow — consume runs in BEGIN IMMEDIATE)
 *   VAL-03  (mismatched amount → mismatched_amount, pending intact)
 *   FLOW-05 (expired pending → expired + DELETE row)
 *   FLOW-06 (replay returns prior comerza_url)
 *   FAIL-01 (no pending + no idempotency record → no_pending)
 *   FAIL-02 (happy path leaves pending intact; only recordSuccess deletes on win)
 */

export type CreateInput = {
  user_id: string;
  channel_id: string;
  amount_text: string;
  nowMs: number;
};

export type CreateOutput = {
  idempotencyKey: string;
  createdAtMs: number;
  expiresAtMs: number;
};

export type ConsumeInput = {
  user_id: string;
  channel_id: string;
  amount_text: string;
  nowMs: number;
  store: IdempotencyStore;
};

export type ConsumeReadyHandle = {
  ok: true;
  replay: false;
  idempotencyKey: string;
  amount_text: string;
  createdAtMs: number;
};

export type ConsumeReplay = {
  ok: true;
  replay: true;
  url: string;
};

export type ConsumeFailure = {
  ok: false;
  kind: 'no_pending' | 'expired' | 'mismatched_amount';
};

export type ConsumeResult = ConsumeReadyHandle | ConsumeReplay | ConsumeFailure;

export type PendingPriceServiceOptions = {
  ttlMs: number;
};

type PendingRow = {
  user_id: string;
  channel_id: string;
  amount_text: string;
  created_at_ms: number;
  expires_at_ms: number;
};

export class PendingPriceService {
  private readonly upsert: Database.Statement;
  private readonly select: Database.Statement;
  private readonly del: Database.Statement;
  private readonly consumeTx: (i: ConsumeInput) => ConsumeResult;
  private readonly ttlMs: number;

  constructor(
    private readonly db: Database.Database,
    options: PendingPriceServiceOptions,
  ) {
    this.ttlMs = options.ttlMs;

    this.upsert = db.prepare(
      'INSERT OR REPLACE INTO pending_prices ' +
        '(user_id, channel_id, amount_text, created_at_ms, expires_at_ms) ' +
        'VALUES (?,?,?,?,?)',
    );
    this.select = db.prepare(
      'SELECT * FROM pending_prices WHERE user_id=? AND channel_id=?',
    );
    this.del = db.prepare(
      'DELETE FROM pending_prices WHERE user_id=? AND channel_id=?',
    );

    this.consumeTx = db.transaction((i: ConsumeInput): ConsumeResult => {
      const row = this.select.get(i.user_id, i.channel_id) as PendingRow | undefined;
      if (!row) {
        const prior = i.store.findByLookup(i.user_id, i.channel_id, i.amount_text);
        if (prior !== null) return { ok: true, replay: true, url: prior };
        return { ok: false, kind: 'no_pending' };
      }
      if (i.nowMs >= row.expires_at_ms) {
        this.del.run(i.user_id, i.channel_id);
        return { ok: false, kind: 'expired' };
      }
      if (row.amount_text !== i.amount_text) {
        return { ok: false, kind: 'mismatched_amount' };
      }
      return {
        ok: true,
        replay: false,
        idempotencyKey: buildIdempotencyKey(i.user_id, i.channel_id, row.created_at_ms),
        amount_text: row.amount_text,
        createdAtMs: row.created_at_ms,
      };
    }).immediate;
  }

  create(input: CreateInput): CreateOutput {
    const expiresAtMs = input.nowMs + this.ttlMs;
    this.upsert.run(
      input.user_id,
      input.channel_id,
      input.amount_text,
      input.nowMs,
      expiresAtMs,
    );
    return {
      idempotencyKey: buildIdempotencyKey(input.user_id, input.channel_id, input.nowMs),
      createdAtMs: input.nowMs,
      expiresAtMs,
    };
  }

  consume(input: ConsumeInput): ConsumeResult {
    return this.consumeTx(input);
  }
}
