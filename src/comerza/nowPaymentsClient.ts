import type {
  CreatePaymentLinkInput,
  CreatePaymentLinkResult,
  IComerzaClient,
} from './types.js';

export type NowPaymentsClientOptions = {
  apiKey: string;
  successUrlTemplate?: (input: CreatePaymentLinkInput) => string;
  cancelUrlTemplate?: (input: CreatePaymentLinkInput) => string;
  ipnCallbackUrl?: string;
};

const NOWPAYMENTS_API = 'https://api.nowpayments.io/v1/invoice';

export class NowPaymentsClient implements IComerzaClient {
  constructor(private readonly opts: NowPaymentsClientOptions) {}

  async createPaymentLink(input: CreatePaymentLinkInput): Promise<CreatePaymentLinkResult> {
    const amount = Number(input.amount_text);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, kind: 'invalid_request', message: `invalid amount: ${input.amount_text}` };
    }

    const body: Record<string, unknown> = {
      price_amount: amount,
      price_currency: 'usd',
      order_id: input.idempotency_key,
      order_description: `Auction ${input.idempotency_key}`,
    };
    if (this.opts.successUrlTemplate) body['success_url'] = this.opts.successUrlTemplate(input);
    if (this.opts.cancelUrlTemplate) body['cancel_url'] = this.opts.cancelUrlTemplate(input);
    if (this.opts.ipnCallbackUrl) body['ipn_callback_url'] = this.opts.ipnCallbackUrl;

    let res: Response;
    try {
      res = await fetch(NOWPAYMENTS_API, {
        method: 'POST',
        headers: {
          'x-api-key': this.opts.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      return {
        ok: false,
        kind: 'transient',
        message: `network error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    let json: { id?: string; invoice_url?: string; message?: string } = {};
    try {
      json = (await res.json()) as typeof json;
    } catch {
      /* status decides */
    }

    if (res.ok && json.invoice_url) {
      return { ok: true, url: json.invoice_url, provider_ref: json.id };
    }
    const message = json.message ?? `HTTP ${res.status}`;
    if (res.status >= 500 || res.status === 429) {
      return { ok: false, kind: 'transient', message };
    }
    if ([400, 401, 403, 404, 422].includes(res.status)) {
      return { ok: false, kind: 'invalid_request', message };
    }
    return { ok: false, kind: 'unknown', message };
  }
}
