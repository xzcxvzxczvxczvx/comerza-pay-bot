import type {
  CreatePaymentLinkInput,
  CreatePaymentLinkResult,
  IComerzaClient,
} from './types.js';

export type MockComerzaOptions = {
  mode?: 'success' | 'transient_failure' | 'invalid_request';
  baseUrl?: string;
};

export class MockComerzaClient implements IComerzaClient {
  constructor(private readonly opts: MockComerzaOptions = {}) {}

  async createPaymentLink(input: CreatePaymentLinkInput): Promise<CreatePaymentLinkResult> {
    const mode = this.opts.mode ?? 'success';
    if (mode === 'transient_failure') {
      return { ok: false, kind: 'transient', message: 'mock: simulated transient failure' };
    }
    if (mode === 'invalid_request') {
      return { ok: false, kind: 'invalid_request', message: 'mock: simulated invalid request' };
    }
    const base = this.opts.baseUrl ?? 'https://mock.comerza.local/checkout';
    return {
      ok: true,
      url: `${base}/${encodeURIComponent(input.idempotency_key)}?amount=${input.amount_text}`,
      provider_ref: `mock_${input.idempotency_key}`,
    };
  }
}
