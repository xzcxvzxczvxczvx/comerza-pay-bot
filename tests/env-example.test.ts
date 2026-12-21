import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ENV_EXAMPLE_PATH = resolve(process.cwd(), '.env.example');
const EXPECTED_KEYS = [
  'DISCORD_TOKEN',
  'DISCORD_CLIENT_ID',
  'DISCORD_GUILD_ID',
  'DB_PATH',
  'LOG_LEVEL',
  'NODE_ENV',
  'MIN_AMOUNT',
  'MAX_AMOUNT',
  'PENDING_TTL_MS',
  'RATE_LIMIT_SETPRICE_MAX',
  'RATE_LIMIT_SETPRICE_WINDOW_MS',
  'RATE_LIMIT_CONFIRMPRICE_MAX',
  'RATE_LIMIT_CONFIRMPRICE_WINDOW_MS',
];

describe('.env.example', () => {
  it('lists all expected keys', () => {
    expect(existsSync(ENV_EXAMPLE_PATH), '.env.example must exist (Plan 00)').toBe(true);
    const content = readFileSync(ENV_EXAMPLE_PATH, 'utf-8');
    for (const key of EXPECTED_KEYS) {
      expect(content, `${key} must appear in .env.example`).toMatch(
        new RegExp(`^${key}=`, 'm'),
      );
    }
  });

  it('no real secrets', () => {
    expect(existsSync(ENV_EXAMPLE_PATH), '.env.example must exist (Plan 00)').toBe(true);
    const content = readFileSync(ENV_EXAMPLE_PATH, 'utf-8');
    const lines = content.split('\n').filter((l) => l.includes('=') && !l.trimStart().startsWith('#'));
    for (const line of lines) {
      const value = line.split('=').slice(1).join('=');
      // Real Discord tokens are 50+ chars of base64-ish data
      expect(value, `Possible real secret leaked on line: ${line}`).not.toMatch(
        /^[A-Za-z0-9_.\-]{50,}$/,
      );
    }
  });
});
