import {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  type ChatInputCommandInteraction,
  type Interaction,
} from 'discord.js';
import type { Logger } from 'pino';
import type { Config } from './config.js';
import type { PendingPriceService } from './domain/pendingPriceService.js';
import type { IdempotencyStore } from './domain/idempotencyStore.js';
import type { RateLimiter } from './domain/rateLimiter.js';
import type { IComerzaClient } from './comerza/types.js';
import type { PaymentWatchStore } from './notifier/paymentWatchStore.js';
import { handleSetPrice } from './commands/setprice.js';
import { handleConfirmPrice } from './commands/confirmprice.js';

export type BotDeps = {
  config: Config;
  logger: Logger;
  pending: PendingPriceService;
  idempotency: IdempotencyStore;
  rateLimiterSet: RateLimiter;
  rateLimiterConfirm: RateLimiter;
  comerza: IComerzaClient;
  paymentWatch?: PaymentWatchStore;
  now: () => number;
};

export function createBot(deps: BotDeps): Client {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  // Build the per-command dep slices once — the Map dispatch is hot path.
  const setpriceDeps = {
    config: deps.config,
    logger: deps.logger,
    pending: deps.pending,
    rateLimiter: deps.rateLimiterSet,
    now: deps.now,
  };
  const confirmpriceDeps = {
    config: deps.config,
    logger: deps.logger,
    pending: deps.pending,
    idempotency: deps.idempotency,
    rateLimiter: deps.rateLimiterConfirm,
    comerza: deps.comerza,
    paymentWatch: deps.paymentWatch,
    now: deps.now,
  };

  const handlers = new Map<string, (i: ChatInputCommandInteraction) => Promise<void>>([
    ['setprice', (i) => handleSetPrice(i, setpriceDeps)],
    ['confirmprice', (i) => handleConfirmPrice(i, confirmpriceDeps)],
  ]);

  client.once(Events.ClientReady, (c) => {
    deps.logger.info({ event: 'bot_ready', user: c.user.tag }, 'discord client ready');
  });

  client.on(Events.InteractionCreate, async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand()) return;
    const handler = handlers.get(interaction.commandName);
    if (!handler) return; // Unknown command — silently ignore (Discord shouldn't dispatch unregistered names anyway)

    try {
      await handler(interaction);
    } catch (err) {
      deps.logger.error(
        {
          event: 'handler_unhandled_error',
          err,
          command: interaction.commandName,
          user_id: interaction.user.id,
          guild_id: interaction.guildId,
          channel_id: interaction.channelId,
        },
        'unhandled error in handler',
      );
      // Best-effort fallback reply — swallow secondary errors.
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.followUp({ content: 'Unexpected error.', flags: MessageFlags.Ephemeral });
        } else {
          await interaction.reply({ content: 'Unexpected error.', flags: MessageFlags.Ephemeral });
        }
      } catch {
        // Cannot recover; the original error is already logged.
      }
    }
  });

  return client;
}
