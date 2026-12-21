import { describe, it, expect, vi } from 'vitest';
import { MessageFlags } from 'discord.js';
import { openDatabase } from '../../src/db.js';
import { PendingPriceService } from '../../src/domain/pendingPriceService.js';
import { RateLimiter } from '../../src/domain/rateLimiter.js';
import { handleSetPrice } from '../../src/commands/setprice.js';
import { USER_MESSAGES } from '../../src/commands/messages.js';
import type { SetPriceDeps } from '../../src/commands/setprice.js';

const NOW = 1_000_000_000;

const validConfig = {
  DISCORD_TOKEN: 'x',
  DISCORD_CLIENT_ID: '12345678901234567',
  DISCORD_GUILD_ID: '12345678901234567',
  DB_PATH: ':memory:',
  LOG_LEVEL: 'info',
  NODE_ENV: 'test' as const,
  MIN_AMOUNT: '1.00',
  MAX_AMOUNT: '10000.00',
  PENDING_TTL_MS: 300000,
  RATE_LIMIT_SETPRICE_MAX: 3,
  RATE_LIMIT_SETPRICE_WINDOW_MS: 60000,
  RATE_LIMIT_CONFIRMPRICE_MAX: 10,
  RATE_LIMIT_CONFIRMPRICE_WINDOW_MS: 60000,
  USE_MOCK_PAYMENTS: true,
  STRIPE_SECRET_KEY: undefined,
  NOWPAYMENTS_API_KEY: undefined,
  MOCK_COMERZA_MODE: 'success' as const,
  ALLOWED_ROLE_NAME: 'cashier',
  ALLOWED_USER_IDS: [] as string[],
};

function makeInteraction(overrides: Record<string, unknown> = {}) {
  return {
    reply: vi.fn().mockResolvedValue(undefined),
    user: { id: '111111111111111111' },
    guildId: '12345678901234567',
    channelId: '222222222222222222',
    member: {
      user: { id: '111111111111111111' },
      roles: {
        cache: Object.assign(new Map([['r1', { name: 'cashier' }]]), {
          some: (fn: (r: { name: string }) => boolean) => [{ name: 'cashier' }].some(fn),
        }),
      },
    },
    options: { getString: vi.fn().mockReturnValue('12.50') },
    ...overrides,
  } as any;
}

function makeDeps(overrides: Partial<SetPriceDeps> = {}): SetPriceDeps & { db: ReturnType<typeof openDatabase> } {
  const db = openDatabase(':memory:');
  return {
    db,
    config: validConfig as any,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any,
    pending: new PendingPriceService(db, { ttlMs: 300000 }),
    rateLimiter: new RateLimiter(db, { windowMs: 60000, maxCount: 3 }),
    now: () => NOW,
    ...overrides,
  };
}

describe('handleSetPrice', () => {
  it('rejects DM use with server_only ephemeral message', async () => {
    const interaction = makeInteraction({ guildId: null, member: null });
    const deps = makeDeps();
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.server_only, flags: MessageFlags.Ephemeral }),
    );
  });

  it('DM check runs before ACL — non-authorized DM user gets server_only NOT not_authorized', async () => {
    const interaction = makeInteraction({ guildId: null, member: null });
    const deps = makeDeps({ config: { ...validConfig, ALLOWED_USER_IDS: [] } as any });
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalled();
    const firstCall = interaction.reply.mock.calls[0][0];
    expect(firstCall.content).toBe(USER_MESSAGES.server_only);
    expect(firstCall.content).not.toBe(USER_MESSAGES.not_authorized);
  });

  it('rejects unauthorized user with not_authorized ephemeral', async () => {
    const interaction = makeInteraction({
      member: {
        user: { id: '999999999999999999' },
        roles: {
          cache: Object.assign(new Map([['r1', { name: 'cleaner' }]]), {
            some: (fn: (r: { name: string }) => boolean) => [{ name: 'cleaner' }].some(fn),
          }),
        },
      },
    });
    const deps = makeDeps({ config: { ...validConfig, ALLOWED_ROLE_NAME: 'cashier', ALLOWED_USER_IDS: [] } as any });
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.not_authorized, flags: MessageFlags.Ephemeral }),
    );
  });

  it('rejects rate_limited user', async () => {
    const db = openDatabase(':memory:');
    const rateLimiter = new RateLimiter(db, { windowMs: 60000, maxCount: 2 });
    rateLimiter.check('111111111111111111', 'setprice', NOW);
    rateLimiter.check('111111111111111111', 'setprice', NOW);
    const interaction = makeInteraction();
    const deps = makeDeps({ rateLimiter, config: { ...validConfig, RATE_LIMIT_SETPRICE_MAX: 2 } as any });
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.rate_limited }),
    );
  });

  it('rejects invalid_amount', async () => {
    const interaction = makeInteraction({ options: { getString: vi.fn().mockReturnValue('abc') } });
    const deps = makeDeps();
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.invalid_amount }),
    );
  });

  it('rejects out_of_range', async () => {
    const interaction = makeInteraction({ options: { getString: vi.fn().mockReturnValue('999999.99') } });
    const deps = makeDeps({ config: { ...validConfig, MAX_AMOUNT: '10000.00' } as any });
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.out_of_range }),
    );
  });

  it('stores pending row on success (FLOW-01)', async () => {
    const db = openDatabase(':memory:');
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    const interaction = makeInteraction({ options: { getString: vi.fn().mockReturnValue('12.50') } });
    const deps = makeDeps({ pending, config: { ...validConfig } as any });
    // db is shared via the closure
    try { await handleSetPrice(interaction, deps as any); } catch {}
    const row = db.prepare('SELECT amount_text FROM pending_prices WHERE user_id=? AND channel_id=?').get('111111111111111111', '222222222222222222');
    expect(row).toEqual({ amount_text: '12.50' });
  });

  it('echoes amount in reply (FLOW-02)', async () => {
    const interaction = makeInteraction({ options: { getString: vi.fn().mockReturnValue('12.50') } });
    const deps = makeDeps();
    try { await handleSetPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalled();
    const content: string = interaction.reply.mock.calls[0][0].content ?? interaction.reply.mock.calls[0][0];
    expect(content).toContain('12.50');
    expect(content).toContain('/confirmprice 12.50');
  });

  it('logs LOG-02 fields with outcome=success', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any;
    const interaction = makeInteraction();
    const deps = makeDeps({ logger });
    try { await handleSetPrice(interaction, deps); } catch {}
    const infoCalls: unknown[][] = logger.info.mock.calls;
    const logEntry = infoCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['event'] === 'command_invocation' && obj['command'] === 'setprice';
    });
    expect(logEntry).toBeDefined();
    const obj = logEntry![0] as Record<string, unknown>;
    expect(obj['user_id']).toBeDefined();
    expect(obj['guild_id']).toBeDefined();
    expect(obj['channel_id']).toBeDefined();
    expect(obj['outcome']).toBe('success');
  });

  it('LOG-02: log object never contains amount_text alongside user_id (Pitfall 6)', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any;
    const interaction = makeInteraction();
    const deps = makeDeps({ logger });
    try { await handleSetPrice(interaction, deps); } catch {}
    const allCalls = [...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls];
    for (const args of allCalls) {
      const obj = args[0] as Record<string, unknown>;
      if (obj && obj['user_id']) {
        expect(obj).not.toHaveProperty('amount_text');
      }
    }
  });
});
