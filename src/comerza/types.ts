export type CreatePaymentLinkInput = {
  amount_text: string;
  user_id: string;
  channel_id: string;
  idempotency_key: string;
};


export type CreatePaymentLinkResult =
  | { ok: true; url: string; provider_ref?: string }
  | { ok: false; kind: 'transient' | 'invalid_request' | 'unknown'; message: string };

export interface IComerzaClient {
  createPaymentLink(input: CreatePaymentLinkInput): Promise<CreatePaymentLinkResult>;
}
