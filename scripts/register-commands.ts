// scripts/register-commands.ts
// Run with: tsx scripts/register-commands.ts
// Standalone — does NOT import src/bot.ts (REG-01 success criterion).
// Env vars are NOT auto-loaded from .env (RESEARCH Open Question 1).
import { REST, Routes } from 'discord.js';
import { loadConfig } from '../src/config.js';
import { ALL_COMMANDS_JSON } from '../src/commands/definitions.js';

const result = loadConfig();
if (!result.ok) {
  console.error('config invalid:', result.problems);
  process.exit(1);
}
const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = result.config;

const rest = new REST().setToken(DISCORD_TOKEN);

try {
  console.log(
    `Registering ${ALL_COMMANDS_JSON.length} commands to guild ${DISCORD_GUILD_ID}...`,
  );
  const data = (await rest.put(
    Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID),
    { body: ALL_COMMANDS_JSON },
  )) as unknown[];
  console.log(`OK — Discord acknowledged ${data.length} commands.`);
  process.exit(0); // Pitfall 8 — REST keep-alive sockets prevent natural exit
} catch (err) {
  console.error('register-commands failed:', err);
  process.exit(1);
}
