import { describe, it, expect } from 'vitest';
import { openDatabase } from '../../src/db.js';
import { PendingPriceService } from '../../src/domain/pendingPriceService.js';
import { IdempotencyStore } from '../../src/domain/idempotencyStore.js';
import { MockComerzaClient } from '../../src/comerza/mockClient.js';

describe('PAY-02 e2e mock-mode flow', () => {
  it('completes /setprice → /confirmprice and returns a mock pay URL', async () => {
    const db = openDatabase(':memory:');
    const pending = new PendingPriceService(db, { ttlMs: 300_000 });
    const store = new IdempotencyStore(db);
    const comerza = new MockComerzaClient(); // zero env vars

    const created = pending.create({
      user_id: '111111111111111111',
      channel_id: '222222222222222222',
      amount_text: '12.50',
      nowMs: 1_000,
    });

    const consumed = pending.consume({
      user_id: '111111111111111111',
      channel_id: '222222222222222222',
      amount_text: '12.50',
      nowMs: 2_000,
      store,
    });
    if (!consumed.ok || consumed.replay) throw new Error('expected ready handle');

    const result = await comerza.createPaymentLink({
      amount_text: consumed.amount_text,
      user_id: '111111111111111111',
      channel_id: '222222222222222222',
      idempotency_key: consumed.idempotencyKey,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toMatch(/^https:\/\/mock\.comerza\.local\/checkout\//);
      const recorded = store.recordSuccess({
        idempotency_key: consumed.idempotencyKey,
        user_id: '111111111111111111',
        channel_id: '222222222222222222',
        amount_text: '12.50',
        created_at_ms: created.createdAtMs,
        comerza_url: result.url,
      });
      expect(recorded.winner).toBe(true);
      expect(recorded.url).toBe(result.url);
    }
  });
});
