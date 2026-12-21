import { SlashCommandBuilder } from 'discord.js';

export const setPriceCommand = new SlashCommandBuilder()
  .setName('setprice')
  .setDescription('Stage a pending price for confirmation')
  .addStringOption((option) =>
    option.setName('amount').setDescription('Amount, e.g. 12.50').setRequired(true),
  )
  .setDMPermission(false);

export const confirmPriceCommand = new SlashCommandBuilder()
  .setName('confirmprice')
  .setDescription('Confirm the pending price and generate a Pay link')
  .addStringOption((option) =>
    option
      .setName('amount')
      .setDescription('Same amount you sent to /setprice')
      .setRequired(true),
  )
  .setDMPermission(false);

export const ALL_COMMANDS = [setPriceCommand, confirmPriceCommand] as const;

export const ALL_COMMANDS_JSON = ALL_COMMANDS.map((c) => c.toJSON());
