import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Routes } from 'discord.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// put must be module-scoped so the hoisted vi.mock factory can capture it.
const put = vi.fn().mockResolvedValue([{}, {}]);

// vi.mock is hoisted to module top — factory must reference module-scope variables only.
// REST must be mocked as a class (function constructor) because the script uses `new REST()`.
vi.mock('discord.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('discord.js')>();
  return {
    ...actual,
    REST: vi.fn().mockImplementation(function (this: unknown) {
      return {
        setToken: vi.fn().mockReturnThis(),
        put,
      };
    }),
  };
});

// Mock process.exit so the script doesn't terminate the test runner.
vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);

describe('register-commands', () => {
  it('rest.put called with applicationGuildCommands route + body length 2', async () => {
    put.mockClear();

    const clientId = '12345678901234567';
    const guildId = '98765432109876543';

    const originalEnv = process.env;
    process.env = {
      ...originalEnv,
      DISCORD_TOKEN: 'token-x',
      DISCORD_CLIENT_ID: clientId,
      DISCORD_GUILD_ID: guildId,
      ALLOWED_ROLE_NAME: 'cashier',
      USE_MOCK_PAYMENTS: 'true',
      MOCK_COMERZA_MODE: 'success',
    };

    try {
      await import('../../scripts/register-commands.js');
    } catch {
      // skeleton throws — put was never called
    } finally {
      process.env = originalEnv;
    }

    // This assertion will FAIL while skeleton throws instead of calling put
    expect(put).toHaveBeenCalledOnce();
    const [routeArg, bodyArg] = put.mock.calls[0] as [string, { body: unknown[] }];
    expect(routeArg).toBe(Routes.applicationGuildCommands(clientId, guildId));
    expect(bodyArg.body.length).toBe(2);
  });

  it('scripts/register-commands.ts does not import src/bot.ts', () => {
    const scriptPath = resolve(__dirname, '../../scripts/register-commands.ts');
    const source = readFileSync(scriptPath, 'utf8');
    expect(source).not.toContain('../src/bot');
    expect(source).not.toContain('./src/bot');
  });
});
