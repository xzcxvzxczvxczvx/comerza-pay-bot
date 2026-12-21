import type Database from 'better-sqlite3';

/**
 * Build the idempotency key shared between PendingPriceService and IdempotencyStore.
 * Format: `${user_id}:${channel_id}:${created_at_ms}` — established when /setprice
 * inserts the pending row, then re-used at /confirmprice time.
 */
export function buildIdempotencyKey(
  userId: string,
  channelId: string,
  createdAtMs: number,
): string {
  return `${userId}:${channelId}:${createdAtMs}`;
}

export type RecordSuccessInput = {
  idempotency_key: string;
  user_id: string;
  channel_id: string;
  amount_text: string;
  created_at_ms: number;
  comerza_url: string;
};

export type RecordSuccessOutput = { winner: boolean; url: string };

/**
 * IdempotencyStore — owns ABUSE-03 (atomic single-winner among concurrent confirms)
 * and the FAIL-03 lookup half (re-reply with original Comerza URL after the pending
 * row was deleted by the original winner).
 *
 * recordSuccess runs inside BEGIN IMMEDIATE via better-sqlite3's
 * `db.transaction(fn).immediate`, atomically pairing the audit insert with the
 * pending_prices delete on the winning path.
 */
export class IdempotencyStore {
  private readonly insertOrIgnore: Database.Statement;
  private readonly fetchByKey: Database.Statement;
  private readonly deletePending: Database.Statement;
  private readonly latestByLookup: Database.Statement;
  private readonly recordSuccessTx: (i: RecordSuccessInput) => RecordSuccessOutput;

  constructor(private readonly db: Database.Database) {
    this.insertOrIgnore = db.prepare(
      'INSERT OR IGNORE INTO idempotency_records ' +
        '(idempotency_key, user_id, channel_id, amount_text, created_at_ms, comerza_url) ' +
        'VALUES (?,?,?,?,?,?)',
    );
    this.fetchByKey = db.prepare(
      'SELECT comerza_url FROM idempotency_records WHERE idempotency_key=?',
    );
    this.deletePending = db.prepare(
      'DELETE FROM pending_prices WHERE user_id=? AND channel_id=?',
    );
    this.latestByLookup = db.prepare(
      'SELECT comerza_url FROM idempotency_records ' +
        'WHERE user_id=? AND channel_id=? AND amount_text=? ' +
        'ORDER BY created_at_ms DESC LIMIT 1',
    );

    this.recordSuccessTx = db.transaction((i: RecordSuccessInput): RecordSuccessOutput => {
      const r = this.insertOrIgnore.run(
        i.idempotency_key,
        i.user_id,
        i.channel_id,
        i.amount_text,
        i.created_at_ms,
        i.comerza_url,
      );
      if (r.changes === 0) {
        // Race lost — another writer inserted the same idempotency_key.
        // Fetch the persisted (winner's) URL. Do NOT delete pending_prices —
        // the winner already did, or will. This also indirectly preserves
        // FAIL-02 semantics (Comerza error before recordSuccess leaves pending intact).
        const row = this.fetchByKey.get(i.idempotency_key) as
          | { comerza_url: string }
          | undefined;
        if (!row) {
          throw new Error(
            'idempotency_records race-loss but no row found for key ' + i.idempotency_key,
          );
        }
        return { winner: false, url: row.comerza_url };
      }
      // Winner: insert succeeded (changes === 1). Delete the pending row.
      this.deletePending.run(i.user_id, i.channel_id);
      return { winner: true, url: i.comerza_url };
    }).immediate;
  }

  recordSuccess(input: RecordSuccessInput): RecordSuccessOutput {
    return this.recordSuccessTx(input);
  }

  /**
   * FAIL-03 lookup half: most-recently-created comerza_url for a
   * (user_id, channel_id, amount_text) tuple, or null. Index
   * idx_idempotency_lookup serves this query.
   */
  findByLookup(userId: string, channelId: string, amountText: string): string | null {
    const row = this.latestByLookup.get(userId, channelId, amountText) as
      | { comerza_url: string }
      | undefined;
    return row?.comerza_url ?? null;
  }
}
