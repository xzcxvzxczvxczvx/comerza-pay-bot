import type Database from 'better-sqlite3';

export type PaymentProvider = 'stripe' | 'nowpayments';

export type WatchedPayment = {
  provider: PaymentProvider;
  provider_ref: string;
  idempotency_key: string;
  user_id: string;
  channel_id: string;
  amount_text: string;
  status: 'pending' | 'paid' | 'expired';
  created_at_ms: number;
  notified_at_ms: number | null;
};

export class PaymentWatchStore {
  constructor(private readonly db: Database.Database) {}

  add(p: Omit<WatchedPayment, 'status' | 'notified_at_ms'>): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO payment_watch ' +
          '(provider, provider_ref, idempotency_key, user_id, channel_id, amount_text, status, created_at_ms) ' +
          "VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
      )
      .run(p.provider, p.provider_ref, p.idempotency_key, p.user_id, p.channel_id, p.amount_text, p.created_at_ms);
  }

  pending(provider?: PaymentProvider): WatchedPayment[] {
    const stmt = provider
      ? this.db.prepare("SELECT * FROM payment_watch WHERE status = 'pending' AND provider = ?")
      : this.db.prepare("SELECT * FROM payment_watch WHERE status = 'pending'");
    return (provider ? stmt.all(provider) : stmt.all()) as WatchedPayment[];
  }

  markPaid(provider: PaymentProvider, provider_ref: string, nowMs: number): void {
    this.db
      .prepare(
        "UPDATE payment_watch SET status = 'paid', notified_at_ms = ? WHERE provider = ? AND provider_ref = ?",
      )
      .run(nowMs, provider, provider_ref);
  }

  markExpired(provider: PaymentProvider, provider_ref: string): void {
    this.db
      .prepare("UPDATE payment_watch SET status = 'expired' WHERE provider = ? AND provider_ref = ?")
      .run(provider, provider_ref);
  }
}
