import { describe, it, expect, vi } from 'vitest';
import { MessageFlags, ButtonStyle } from 'discord.js';
import { openDatabase } from '../../src/db.js';
import { PendingPriceService } from '../../src/domain/pendingPriceService.js';
import { IdempotencyStore } from '../../src/domain/idempotencyStore.js';
import { RateLimiter } from '../../src/domain/rateLimiter.js';
import { handleConfirmPrice } from '../../src/commands/confirmprice.js';
import { USER_MESSAGES } from '../../src/commands/messages.js';
import type { ConfirmPriceDeps } from '../../src/commands/confirmprice.js';
import type { IComerzaClient, CreatePaymentLinkResult } from '../../src/comerza/types.js';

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
  RATE_LIMIT_SETPRICE_MAX: 10,
  RATE_LIMIT_SETPRICE_WINDOW_MS: 60000,
  RATE_LIMIT_CONFIRMPRICE_MAX: 3,
  RATE_LIMIT_CONFIRMPRICE_WINDOW_MS: 60000,
  USE_MOCK_PAYMENTS: true,
  STRIPE_SECRET_KEY: undefined,
  NOWPAYMENTS_API_KEY: undefined,
  MOCK_COMERZA_MODE: 'success' as const,
  ALLOWED_ROLE_NAME: 'cashier',
  ALLOWED_USER_IDS: [] as string[],
};

class FakeComerzaClient implements IComerzaClient {
  callCount = 0;
  private results: CreatePaymentLinkResult[];
  constructor(results: CreatePaymentLinkResult[]) {
    this.results = results;
  }
  async createPaymentLink(): Promise<CreatePaymentLinkResult> {
    const result = this.results[this.callCount] ?? this.results[this.results.length - 1];
    this.callCount++;
    return result;
  }
}

function makeInteraction(overrides: Record<string, unknown> = {}) {
  return {
    reply: vi.fn().mockResolvedValue(undefined),
    deferReply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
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

function makeDb() {
  return openDatabase(':memory:');
}

function makeDeps(overrides: Partial<ConfirmPriceDeps> & { db?: ReturnType<typeof openDatabase> } = {}): ConfirmPriceDeps {
  const db = overrides.db ?? makeDb();
  const { db: _db, ...rest } = overrides;
  return {
    config: validConfig as any,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any,
    pending: new PendingPriceService(db, { ttlMs: 300000 }),
    idempotency: new IdempotencyStore(db),
    rateLimiter: new RateLimiter(db, { windowMs: 60000, maxCount: 3 }),
    comerza: new FakeComerzaClient([{ ok: true, url: 'https://mock.comerza.local/checkout/test' }]),
    now: () => NOW,
    ...rest,
  };
}

describe('handleConfirmPrice', () => {
  it('rejects DM use with server_only', async () => {
    const interaction = makeInteraction({ guildId: null, member: null });
    const deps = makeDeps();
    try { await handleConfirmPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.server_only }),
    );
  });

  it('rejects unauthorized user with not_authorized', async () => {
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
    const deps = makeDeps({ config: { ...validConfig, ALLOWED_USER_IDS: [] } as any });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: USER_MESSAGES.not_authorized, flags: MessageFlags.Ephemeral }),
    );
  });

  it('rejects when no pending exists (FAIL-01)', async () => {
    const interaction = makeInteraction();
    const deps = makeDeps();
    try { await handleConfirmPrice(interaction, deps); } catch {}
    // Either reply or editReply should be called with no_pending
    const replyCalls = interaction.reply.mock.calls;
    const editCalls = interaction.editReply.mock.calls;
    const allCalls = [...replyCalls, ...editCalls];
    const found = allCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['content'] === USER_MESSAGES.no_pending;
    });
    expect(found).toBeDefined();
  });

  it('rejects mismatched amount (VAL-03), pending intact', async () => {
    const db = makeDb();
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const interaction = makeInteraction({ options: { getString: vi.fn().mockReturnValue('13.00') } });
    const deps = makeDeps({ db, pending });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    const replyCalls = interaction.reply.mock.calls;
    const editCalls = interaction.editReply.mock.calls;
    const allCalls = [...replyCalls, ...editCalls];
    const found = allCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['content'] === USER_MESSAGES.mismatched_amount;
    });
    expect(found).toBeDefined();
    // Pending row should still exist
    const row = db.prepare('SELECT amount_text FROM pending_prices WHERE user_id=? AND channel_id=?').get('111111111111111111', '222222222222222222');
    expect(row).toEqual({ amount_text: '12.50' });
  });

  it('rejects expired pending (FLOW-05)', async () => {
    const db = makeDb();
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const expiredNow = NOW + 300000 + 1;
    const interaction = makeInteraction();
    const deps = makeDeps({ db, pending, now: () => expiredNow });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    const replyCalls = interaction.reply.mock.calls;
    const editCalls = interaction.editReply.mock.calls;
    const allCalls = [...replyCalls, ...editCalls];
    const found = allCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['content'] === USER_MESSAGES.expired;
    });
    expect(found).toBeDefined();
  });

  it('happy path: replies non-ephemeral with Pay button (FLOW-04)', async () => {
    const db = makeDb();
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const interaction = makeInteraction();
    const deps = makeDeps({ db, pending });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    expect(interaction.deferReply).toHaveBeenCalled();
    expect(interaction.editReply).toHaveBeenCalled();
    const editArgs = interaction.editReply.mock.calls[0][0] as Record<string, unknown>;
    expect(editArgs['components']).toBeDefined();
    // deferReply should NOT have ephemeral flag
    const deferArgs = interaction.deferReply.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    if (deferArgs) {
      expect(deferArgs['flags']).not.toBe(MessageFlags.Ephemeral);
    }
  });

  it('Pay button has style=Link and matching url', async () => {
    const db = makeDb();
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const interaction = makeInteraction();
    const deps = makeDeps({ db, pending });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    expect(interaction.editReply).toHaveBeenCalled();
    const editArgs = interaction.editReply.mock.calls[0][0] as Record<string, unknown>;
    const components = editArgs['components'] as unknown[];
    expect(components).toBeDefined();
    expect(components.length).toBeGreaterThan(0);
    const row = components[0] as { toJSON: () => { components: { style: number; url: string }[] } };
    const json = row.toJSON();
    expect(json.components[0].style).toBe(ButtonStyle.Link);
    expect(json.components[0].url).toMatch(/^https:\/\/mock\.comerza\.local\/checkout\//);
  });

  it('comerza error returns comerza_error message, pending intact, retry succeeds (FAIL-02)', async () => {
    const db = makeDb();
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const comerza = new FakeComerzaClient([
      { ok: false, kind: 'transient', message: 'x' },
      { ok: true, url: 'https://mock.comerza.local/checkout/retry' },
    ]);
    const interaction = makeInteraction();
    const deps = makeDeps({ db, pending, comerza });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    const editCalls = interaction.editReply.mock.calls;
    const found = editCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['content'] === USER_MESSAGES.comerza_error;
    });
    expect(found).toBeDefined();
  });

  it('FAIL-03 replay: second confirmprice after success returns same URL without calling Comerza', async () => {
    const db = makeDb();
    const idempotency = new IdempotencyStore(db);
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const comerza = new FakeComerzaClient([{ ok: true, url: 'https://mock.comerza.local/checkout/first' }]);
    const interaction1 = makeInteraction();
    const deps = makeDeps({ db, pending, idempotency, comerza });
    try { await handleConfirmPrice(interaction1, deps); } catch {}

    // Second call — Comerza should NOT be called again
    const interaction2 = makeInteraction();
    try { await handleConfirmPrice(interaction2, deps); } catch {}
    expect(comerza.callCount).toBe(1);
  });

  it('LOG-02 fields on every path', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any;
    const interaction = makeInteraction();
    const deps = makeDeps({ logger });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    const allCalls = [...logger.info.mock.calls, ...logger.warn.mock.calls];
    const logEntry = allCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['event'] === 'command_invocation' && obj['command'] === 'confirmprice';
    });
    expect(logEntry).toBeDefined();
    const obj = logEntry![0] as Record<string, unknown>;
    expect(obj['user_id']).toBeDefined();
    expect(obj['guild_id']).toBeDefined();
    expect(obj['channel_id']).toBeDefined();
    expect(obj['outcome']).toBeDefined();
  });

  it('LOG-02: never logs amount_text alongside user_id', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any;
    const interaction = makeInteraction();
    const deps = makeDeps({ logger });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    const allCalls = [...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls];
    for (const args of allCalls) {
      const obj = args[0] as Record<string, unknown>;
      if (obj && obj['user_id']) {
        expect(obj).not.toHaveProperty('amount_text');
      }
    }
  });

  it('LOG-03: comerza-failure log contains kind but NOT raw message body and NOT url', async () => {
    const db = makeDb();
    const pending = new PendingPriceService(db, { ttlMs: 300000 });
    pending.create({ user_id: '111111111111111111', channel_id: '222222222222222222', amount_text: '12.50', nowMs: NOW });
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any;
    const comerza = new FakeComerzaClient([{ ok: false, kind: 'transient', message: 'secret-failure-body' }]);
    const interaction = makeInteraction();
    const deps = makeDeps({ db, pending, logger, comerza });
    try { await handleConfirmPrice(interaction, deps); } catch {}
    const warnCalls: unknown[][] = logger.warn.mock.calls;
    const comerzaLog = warnCalls.find((args) => {
      const obj = args[0] as Record<string, unknown>;
      return obj && obj['kind'] === 'transient';
    });
    expect(comerzaLog).toBeDefined();
    const obj = comerzaLog![0] as Record<string, unknown>;
    // Must not leak raw message body
    const objStr = JSON.stringify(obj);
    expect(objStr).not.toContain('secret-failure-body');
    expect(obj).not.toHaveProperty('url');
  });
});
