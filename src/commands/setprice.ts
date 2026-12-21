import { MessageFlags } from 'discord.js';
import type { ChatInputCommandInteraction, GuildMember } from 'discord.js';
import type { Logger } from 'pino';
import type { Config } from '../config.js';
import type { PendingPriceService } from '../domain/pendingPriceService.js';
import type { RateLimiter } from '../domain/rateLimiter.js';
import { validateAmount } from '../domain/amount.js';
import { checkAccess } from '../access/guard.js';
import { USER_MESSAGES } from './messages.js';

export type SetPriceDeps = {
  config: Config;
  logger: Logger;
  pending: PendingPriceService;
  rateLimiter: RateLimiter;
  now: () => number;
};

export async function handleSetPrice(
  interaction: ChatInputCommandInteraction,
  deps: SetPriceDeps,
): Promise<void> {
  const baseLog = {
    event: 'command_invocation',
    command: 'setprice',
    user_id: interaction.user.id,
    guild_id: interaction.guildId,
    channel_id: interaction.channelId,
  };

  // Guild-only guard (ACL-02)
  if (!interaction.guildId || !interaction.member) {
    deps.logger.info({ ...baseLog, outcome: 'server_only' }, 'rejected DM');
    await interaction.reply({ content: USER_MESSAGES.server_only, flags: MessageFlags.Ephemeral });
    return;
  }

  // Authorization guard (ACL-01)
  // interaction is in-guild + bot has Guilds intent → discord.js hydrates GuildMember
  const member = interaction.member as GuildMember;
  const access = checkAccess(member, deps.config.ALLOWED_ROLE_NAME, deps.config.ALLOWED_USER_IDS);
  if (!access.ok) {
    deps.logger.info({ ...baseLog, outcome: 'not_authorized' }, 'rejected ACL');
    await interaction.reply({ content: USER_MESSAGES.not_authorized, flags: MessageFlags.Ephemeral });
    return;
  }

  // Rate-limit (ABUSE-01)
  const rl = deps.rateLimiter.check(interaction.user.id, 'setprice', deps.now());
  if (!rl.ok) {
    deps.logger.info({ ...baseLog, outcome: 'rate_limited' }, 'rejected rate limit');
    await interaction.reply({ content: USER_MESSAGES.rate_limited, flags: MessageFlags.Ephemeral });
    return;
  }

  // Amount validation (VAL-01/02)
  const raw = interaction.options.getString('amount', true);
  const v = validateAmount(raw, deps.config.MIN_AMOUNT, deps.config.MAX_AMOUNT);
  if (!v.ok) {
    deps.logger.info({ ...baseLog, outcome: v.kind }, 'amount rejected');
    const content = v.kind === 'invalid_amount' ? USER_MESSAGES.invalid_amount : USER_MESSAGES.out_of_range;
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    return;
  }

  // Domain action (FLOW-01)
  deps.pending.create({
    user_id: interaction.user.id,
    channel_id: interaction.channelId,
    amount_text: v.value.amount_text,
    nowMs: deps.now(),
  });

  // Reply (FLOW-02)
  await interaction.reply({
    content: `Pending price set to **${v.value.amount_text}**. Send \`/confirmprice ${v.value.amount_text}\` to generate a Pay link (expires in 5 min).`,
    flags: MessageFlags.Ephemeral,
  });

  // Success log (LOG-02) — no amount_text key in this object
  deps.logger.info({ ...baseLog, outcome: 'success' }, 'pending stored');
}
