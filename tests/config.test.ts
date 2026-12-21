import { describe, expect, it } from 'vitest';

const validBase = {
  DISCORD_TOKEN: 'x',
  DISCORD_CLIENT_ID: '12345678901234567',
  DISCORD_GUILD_ID: '12345678901234567',
  USE_MOCK_PAYMENTS: 'true',
  ALLOWED_ROLE_NAME: 'cashier',
};

describe('loadConfig', () => {
  it('aggregates missing', async () => {
    const mod = await import('../src/config.js').catch(() => null);
    expect(mod, 'src/config.ts must exist (Plan 01)').not.toBeNull();
    const result = mod!.loadConfig({});
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const vars = result.problems.map((p: { var: string }) => p.var);
    expect(vars).toContain('DISCORD_TOKEN');
    expect(vars).toContain('DISCORD_CLIENT_ID');
    expect(vars).toContain('DISCORD_GUILD_ID');
    const missingKinds = result.problems
      .filter((p: { var: string; kind: string }) =>
        ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID'].includes(p.var),
      )
      .map((p: { kind: string }) => p.kind);
    for (const kind of missingKinds) {
      expect(kind).toBe('missing');
    }
  });

  it('rejects malformed snowflake', async () => {
    const mod = await import('../src/config.js').catch(() => null);
    expect(mod, 'src/config.ts must exist (Plan 01)').not.toBeNull();
    const result = mod!.loadConfig({
      DISCORD_TOKEN: 'x',
      DISCORD_CLIENT_ID: 'abc',
      DISCORD_GUILD_ID: '123',
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const clientIdProblem = result.problems.find(
      (p: { var: string }) => p.var === 'DISCORD_CLIENT_ID',
    );
    expect(clientIdProblem).toBeDefined();
    expect(clientIdProblem!.kind).toBe('invalid');
  });

  it('resolves LOG_LEVEL default', async () => {
    const mod = await import('../src/config.js').catch(() => null);
    expect(mod, 'src/config.ts must exist (Plan 01)').not.toBeNull();

    // development without LOG_LEVEL → debug
    const devResult = mod!.loadConfig({ ...validBase, NODE_ENV: 'development' });
    expect(devResult.ok).toBe(true);
    if (!devResult.ok) throw new Error('expected ok: true');
    expect(devResult.config.LOG_LEVEL).toBe('debug');

    // production without LOG_LEVEL → info
    const prodResult = mod!.loadConfig({ ...validBase, NODE_ENV: 'production' });
    expect(prodResult.ok).toBe(true);
    if (!prodResult.ok) throw new Error('expected ok: true');
    expect(prodResult.config.LOG_LEVEL).toBe('info');

    // explicit LOG_LEVEL wins over derived default
    const warnResult = mod!.loadConfig({
      ...validBase,
      NODE_ENV: 'development',
      LOG_LEVEL: 'warn',
    });
    expect(warnResult.ok).toBe(true);
    if (!warnResult.ok) throw new Error('expected ok: true');
    expect(warnResult.config.LOG_LEVEL).toBe('warn');
  });

  // ─── Phase 2: Domain config ─────────────────────────────────────────

  it('applies all 7 Phase 2 defaults when envs absent', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig(validBase);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    const c = result.config;
    expect(c.MIN_AMOUNT).toBe('1.00');
    expect(c.MAX_AMOUNT).toBe('10000.00');
    expect(c.PENDING_TTL_MS).toBe(300000);
    expect(c.RATE_LIMIT_SETPRICE_MAX).toBe(10);
    expect(c.RATE_LIMIT_SETPRICE_WINDOW_MS).toBe(60000);
    expect(c.RATE_LIMIT_CONFIRMPRICE_MAX).toBe(10);
    expect(c.RATE_LIMIT_CONFIRMPRICE_WINDOW_MS).toBe(60000);
    // Numeric fields are typed as numbers, not strings
    expect(typeof c.PENDING_TTL_MS).toBe('number');
    expect(typeof c.RATE_LIMIT_SETPRICE_MAX).toBe('number');
  });

  it('rejects MIN_AMOUNT="1,000" as invalid (regex)', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase, MIN_AMOUNT: '1,000' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'MIN_AMOUNT');
    expect(p?.kind).toBe('invalid');
  });

  it('rejects MAX_AMOUNT="abc" as invalid', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase, MAX_AMOUNT: 'abc' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'MAX_AMOUNT');
    expect(p?.kind).toBe('invalid');
  });

  it('rejects PENDING_TTL_MS="-5" as invalid (positive)', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase, PENDING_TTL_MS: '-5' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'PENDING_TTL_MS');
    expect(p?.kind).toBe('invalid');
  });

  it('rejects PENDING_TTL_MS="not-a-number" as invalid', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase, PENDING_TTL_MS: 'not-a-number' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'PENDING_TTL_MS');
    expect(p?.kind).toBe('invalid');
  });

  it('rejects MAX_AMOUNT <= MIN_AMOUNT (cross-field refine)', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({
      ...validBase,
      MIN_AMOUNT: '10.00',
      MAX_AMOUNT: '5.00',
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'MAX_AMOUNT');
    expect(p).toBeDefined();
    expect(p!.message).toContain('greater than MIN_AMOUNT');
  });

  it('rejects MAX_AMOUNT === MIN_AMOUNT (strict greater-than)', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({
      ...validBase,
      MIN_AMOUNT: '10.00',
      MAX_AMOUNT: '10.00',
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'MAX_AMOUNT');
    expect(p?.message).toContain('greater than MIN_AMOUNT');
  });

  it('accepts all explicit valid envs with correct types', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({
      ...validBase,
      MIN_AMOUNT: '0.50',
      MAX_AMOUNT: '999.99',
      PENDING_TTL_MS: '120000',
      RATE_LIMIT_SETPRICE_MAX: '5',
      RATE_LIMIT_SETPRICE_WINDOW_MS: '30000',
      RATE_LIMIT_CONFIRMPRICE_MAX: '7',
      RATE_LIMIT_CONFIRMPRICE_WINDOW_MS: '45000',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    const c = result.config;
    expect(c.MIN_AMOUNT).toBe('0.50');
    expect(c.MAX_AMOUNT).toBe('999.99');
    expect(typeof c.MIN_AMOUNT).toBe('string');
    expect(c.PENDING_TTL_MS).toBe(120000);
    expect(c.RATE_LIMIT_SETPRICE_MAX).toBe(5);
    expect(c.RATE_LIMIT_SETPRICE_WINDOW_MS).toBe(30000);
    expect(c.RATE_LIMIT_CONFIRMPRICE_MAX).toBe(7);
    expect(c.RATE_LIMIT_CONFIRMPRICE_WINDOW_MS).toBe(45000);
  });
});

describe('ALLOWED_ROLE_NAME and ALLOWED_USER_IDS', () => {
  it('rejects when ALLOWED_ROLE_NAME is missing', async () => {
    const mod = await import('../src/config.js');
    const { ALLOWED_ROLE_NAME: _, ...baseWithout } = validBase;
    const result = mod.loadConfig(baseWithout);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x: { var: string }) => x.var === 'ALLOWED_ROLE_NAME');
    expect(p).toBeDefined();
    expect(p!.kind).toBe('missing');
  });

  it('accepts when ALLOWED_ROLE_NAME present and ALLOWED_USER_IDS unset', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok: true');
    expect(result.config.ALLOWED_ROLE_NAME).toBe('cashier');
    expect(result.config.ALLOWED_USER_IDS).toEqual([]);
  });

  it('parses ALLOWED_USER_IDS CSV into snowflake array', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({
      ...validBase,
      ALLOWED_USER_IDS: '111111111111111111, 222222222222222222 ,333333333333333333',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok: true');
    expect(result.config.ALLOWED_USER_IDS).toEqual([
      '111111111111111111',
      '222222222222222222',
      '333333333333333333',
    ]);
  });

  it('rejects ALLOWED_USER_IDS containing a non-snowflake', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase, ALLOWED_USER_IDS: '123,abc' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x: { var: string }) => x.var === 'ALLOWED_USER_IDS');
    expect(p).toBeDefined();
  });
});

describe('USE_MOCK_PAYMENTS conditional payment provider vars', () => {
  it('accepts USE_MOCK_PAYMENTS=true with no provider vars', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({ ...validBase, USE_MOCK_PAYMENTS: 'true' });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.config.USE_MOCK_PAYMENTS).toBe(true);
  });

  it('rejects USE_MOCK_PAYMENTS=false when NOWPAYMENTS_API_KEY missing', async () => {
    const mod = await import('../src/config.js');
    const result = mod.loadConfig({
      ...validBase,
      USE_MOCK_PAYMENTS: 'false',
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected ok: false');
    const p = result.problems.find((x) => x.var === 'NOWPAYMENTS_API_KEY');
    expect(p).toBeDefined();
    expect(p!.kind).toBe('missing');
  });
});
