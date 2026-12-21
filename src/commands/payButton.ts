import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

export function buildPayRow(checkoutUrl: string): ActionRowBuilder<ButtonBuilder> {
  const payButton = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setURL(checkoutUrl)
    .setLabel('Pay with Crypto')
    .setEmoji('🪙');
  return new ActionRowBuilder<ButtonBuilder>().addComponents(payButton);
}
