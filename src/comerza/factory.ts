import type { Config } from '../config.js';
import type { CreatePaymentLinkInput, IComerzaClient } from './types.js';
import { MockComerzaClient } from './mockClient.js';
import { NowPaymentsClient } from './nowPaymentsClient.js';

export type { IComerzaClient } from './types.js';

function discordChannelLink(guildId: string, channelId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

export function createComerzaClient(config: Config): IComerzaClient {
  if (config.USE_MOCK_PAYMENTS) {
    return new MockComerzaClient({
      mode: config.MOCK_COMERZA_MODE,
      baseUrl: 'https://mock.nowpayments.local/invoice',
    });
  }
  const guildId = config.DISCORD_GUILD_ID;
  const url = (i: CreatePaymentLinkInput) => discordChannelLink(guildId, i.channel_id);
  return new NowPaymentsClient({
    apiKey: config.NOWPAYMENTS_API_KEY!,
    successUrlTemplate: url,
    cancelUrlTemplate: url,
  });
}
