import type { Client, TextChannel } from 'discord.js';
import type { Logger } from 'pino';
import type { PaymentProvider, PaymentWatchStore, WatchedPayment } from './paymentWatchStore.js';

export type PollerOptions = {
  client: Client;
  store: PaymentWatchStore;
  logger: Logger;
  notifyChannelId: string;
  intervalMs: number;
  nowpaymentsApiKey?: string;
  expireAfterMs?: number;
  now?: () => number;
};

const DEFAULT_EXPIRE = 24 * 60 * 60 * 1000; // 24h

const NOWPAYMENTS_FINISHED = new Set(['finished', 'confirmed', 'sending', 'partially_paid']);

async function checkNowPaymentsByOrderId(
  apiKey: string,
  orderId: string,
): Promise<'paid' | 'pending' | 'expired'> {
  // Filter by limit; NOWPayments doesn't expose order_id query, so scan recent.
  const res = await fetch('https://api.nowpayments.io/v1/payment/?limit=200', {
    headers: { 'x-api-key': apiKey },
  });
  if (!res.ok) return 'pending';
  const json = (await res.json()) as { data?: Array<{ order_id?: string; payment_status?: string }> };
  const match = json.data?.find((p) => p.order_id === orderId);
  if (!match || !match.payment_status) return 'pending';
  if (NOWPAYMENTS_FINISHED.has(match.payment_status)) return 'paid';
  if (match.payment_status === 'expired' || match.payment_status === 'failed' || match.payment_status === 'refunded') {
    return 'expired';
  }
  return 'pending';
}

async function postNotification(
  client: Client,
  channelId: string,
  watched: WatchedPayment,
  logger: Logger,
): Promise<void> {
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased() || !('send' in channel)) {
      logger.warn({ event: 'notify_channel_invalid', channel_id: channelId }, 'notify channel not text-based');
      return;
    }
    await (channel as TextChannel).send(
      `💰 Payment received: **$${watched.amount_text}** via 🪙 Crypto from <@${watched.user_id}>`,
    );
    logger.info(
      {
        event: 'payment_notified',
        provider: watched.provider,
        provider_ref: watched.provider_ref,
        amount_text: watched.amount_text,
      },
      'payment notification posted',
    );
  } catch (err) {
    logger.warn(
      { event: 'notify_post_failed', err: err instanceof Error ? err.message : String(err) },
      'failed to post notification',
    );
  }
}

export function startPaymentPoller(opts: PollerOptions): { stop: () => void } {
  const now = opts.now ?? (() => Date.now());
  const expireAfter = opts.expireAfterMs ?? DEFAULT_EXPIRE;

  const tick = async () => {
    const pending = opts.store.pending();
    for (const w of pending) {
      if (now() - w.created_at_ms > expireAfter) {
        opts.store.markExpired(w.provider, w.provider_ref);
        continue;
      }
      try {
        let status: 'paid' | 'pending' | 'expired' = 'pending';
        if (w.provider === 'nowpayments' && opts.nowpaymentsApiKey) {
          status = await checkNowPaymentsByOrderId(opts.nowpaymentsApiKey, w.idempotency_key);
        }
        if (status === 'paid') {
          opts.store.markPaid(w.provider, w.provider_ref, now());
          await postNotification(opts.client, opts.notifyChannelId, w, opts.logger);
        } else if (status === 'expired') {
          opts.store.markExpired(w.provider, w.provider_ref);
        }
      } catch (err) {
        opts.logger.warn(
          {
            event: 'poll_check_failed',
            provider: w.provider,
            provider_ref: w.provider_ref,
            err: err instanceof Error ? err.message : String(err),
          },
          'poll check failed',
        );
      }
    }
  };

  const handle = setInterval(() => {
    tick().catch((err) => opts.logger.error({ event: 'poll_tick_crashed', err }, 'poll tick crashed'));
  }, opts.intervalMs);

  return {
    stop: () => clearInterval(handle),
  };
}

export type { PaymentProvider } from './paymentWatchStore.js';
