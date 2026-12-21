import { describe, it, expect } from 'vitest';
import { MockComerzaClient } from '../../src/comerza/mockClient.js';

describe('MockComerzaClient', () => {
  it('returns success URL containing idempotency_key', async () => {
    const c = new MockComerzaClient();
    const idempotency_key = 'abc:def:1000';
    const r = await c.createPaymentLink({
      amount_text: '12.50',
      user_id: '1'.repeat(18),
      channel_id: '2'.repeat(18),
      idempotency_key,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error('expected ok');
    expect(r.url).toMatch(/^https:\/\/mock\.comerza\.local\/checkout\//);
    expect(r.url).toContain(encodeURIComponent(idempotency_key));
  });

  it("returns transient failure when mode='transient_failure'", async () => {
    const c = new MockComerzaClient({ mode: 'transient_failure' });
    const r = await c.createPaymentLink({
      amount_text: '1.00',
      user_id: '1'.repeat(18),
      channel_id: '2'.repeat(18),
      idempotency_key: 'k',
    });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected !ok');
    expect(r.kind).toBe('transient');
    expect(r.message).toContain('mock');
  });

  it("returns invalid_request failure when mode='invalid_request'", async () => {
    const c = new MockComerzaClient({ mode: 'invalid_request' });
    const r = await c.createPaymentLink({
      amount_text: '1.00',
      user_id: '1'.repeat(18),
      channel_id: '2'.repeat(18),
      idempotency_key: 'k',
    });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('expected !ok');
    expect(r.kind).toBe('invalid_request');
    expect(r.message).toContain('mock');
  });
});
