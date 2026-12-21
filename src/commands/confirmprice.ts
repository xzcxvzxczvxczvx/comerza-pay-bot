import { MessageFlags, GuildMember } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import type { Logger } from 'pino';
import type { Config } from '../config.js';
import type { PendingPriceService } from '../domain/pendingPriceService.js';
import type { IdempotencyStore } from '../domain/idempotencyStore.js';
import type { RateLimiter } from '../domain/rateLimiter.js';
import type { IComerzaClient } from '../comerza/types.js';
import type { PaymentWatchStore } from '../notifier/paymentWatchStore.js';
import { validateAmount } from '../domain/amount.js';
import { checkAccess } from '../access/guard.js';
import { USER_MESSAGES } from './messages.js';
import { buildPayRow } from './payButton.js';

export type ConfirmPriceDeps = {
  config: Config;
  logger: Logger;
  pending: PendingPriceService;
  idempotency: IdempotencyStore;
  rateLimiter: RateLimiter;
  comerza: IComerzaClient;
  paymentWatch?: PaymentWatchStore;
  now: () => number;
};

export async function handleConfirmPrice(
  interaction: ChatInputCommandInteraction,
  deps: ConfirmPriceDeps,
): Promise<void> {
  const baseLog = {
    event: 'command_invocation' as const,
    command: 'confirmprice' as const,
    user_id: interaction.user.id,
    guild_id: interaction.guildId,
    channel_id: interaction.channelId,
  };

  if (!interaction.guildId || !interaction.member) {
    deps.logger.warn({ ...baseLog, outcome: 'server_only' }, 'server only');
    await interaction.reply({ content: USER_MESSAGES.server_only, flags: MessageFlags.Ephemeral });
    return;
  }

  const member = interaction.member as GuildMember;
  const access = checkAccess(member, deps.config.ALLOWED_ROLE_NAME, deps.config.ALLOWED_USER_IDS);
  if (!access.ok) {
    deps.logger.warn({ ...baseLog, outcome: 'not_authorized' }, 'not authorized');
    await interaction.reply({ content: USER_MESSAGES.not_authorized, flags: MessageFlags.Ephemeral });
    return;
  }

  const rateResult = deps.rateLimiter.check(interaction.user.id, 'confirmprice', deps.now());
  if (!rateResult.ok) {
    deps.logger.warn({ ...baseLog, outcome: 'rate_limited' }, 'rate limited');
    await interaction.reply({ content: USER_MESSAGES.rate_limited, flags: MessageFlags.Ephemeral });
    return;
  }

  const raw = interaction.options.getString('amount') ?? '';
  const v = validateAmount(raw, deps.config.MIN_AMOUNT, deps.config.MAX_AMOUNT);
  if (!v.ok) {
    deps.logger.warn({ ...baseLog, outcome: v.kind }, 'invalid amount');
    await interaction.reply({ content: USER_MESSAGES[v.kind], flags: MessageFlags.Ephemeral });
    return;
  }

  const r = deps.pending.consume({
    user_id: interaction.user.id,
    channel_id: interaction.channelId,
    amount_text: v.value.amount_text,
    nowMs: deps.now(),
    store: deps.idempotency,
  });

  if (!r.ok) {
    deps.logger.warn({ ...baseLog, outcome: r.kind }, 'consume failed');
    await interaction.reply({ content: USER_MESSAGES[r.kind], flags: MessageFlags.Ephemeral });
    return;
  }

  if (r.replay) {
    await interaction.reply({ content: 'Pay link (already generated):', components: [buildPayRow(r.url)] });
    deps.logger.info({ ...baseLog, outcome: 'replay' }, 'replay');
    return;
  }

  await interaction.deferReply();

  const linkResult = await deps.comerza.createPaymentLink({
    amount_text: r.amount_text,
    user_id: interaction.user.id,
    channel_id: interaction.channelId,
    idempotency_key: r.idempotencyKey,
  });

  if (!linkResult.ok) {
    await interaction.editReply({ content: USER_MESSAGES.comerza_error });
    deps.logger.warn({ ...baseLog, outcome: 'comerza_error', kind: linkResult.kind }, 'comerza failure');
    return;
  }

  if (deps.paymentWatch && linkResult.provider_ref) {
    deps.paymentWatch.add({
      provider: 'nowpayments',
      provider_ref: linkResult.provider_ref,
      idempotency_key: r.idempotencyKey,
      user_id: interaction.user.id,
      channel_id: interaction.channelId,
      amount_text: r.amount_text,
      created_at_ms: r.createdAtMs,
    });
  }

  const recorded = deps.idempotency.recordSuccess({
    idempotency_key: r.idempotencyKey,
    user_id: interaction.user.id,
    channel_id: interaction.channelId,
    amount_text: r.amount_text,
    created_at_ms: r.createdAtMs,
    comerza_url: linkResult.url,
  });

  await interaction.editReply({
    content: 'Pay link ready:',
    components: [buildPayRow(recorded.url)],
  });

  deps.logger.info(
    {
      ...baseLog,
      outcome: 'success',
      ...(linkResult.provider_ref ? { provider_ref: linkResult.provider_ref } : {}),
    },
    'paylink issued',
  );
}
