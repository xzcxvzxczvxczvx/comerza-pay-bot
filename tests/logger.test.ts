import { describe, it, expect } from 'vitest';
import { Writable } from 'node:stream';

// NOTE: Plan 02 must export REDACT_PATHS as a named export so this test can build
// an identically-configured pino instance attached to a buffer stream.
// That export becomes part of the locked logger.ts public surface.

describe('createLogger', () => {
  it('constructs', async () => {
    const mod = await import('../src/logger.js').catch(() => null);
    expect(mod, 'src/logger.ts must exist (Plan 02)').not.toBeNull();

    const configMod = await import('../src/config.js').catch(() => null);
    expect(configMod, 'src/config.ts must exist (Plan 01)').not.toBeNull();

    // Use a minimal valid config
    const validConfig = {
      DISCORD_TOKEN: 'token',
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_GUILD_ID: '123456789012345678',
      DB_PATH: ':memory:',
      LOG_LEVEL: 'silent',
      NODE_ENV: 'test' as const,
    };

    const logger = mod!.createLogger(validConfig);
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
  });

  it('redacts token', async () => {
    const mod = await import('../src/logger.js').catch(() => null);
    expect(mod, 'src/logger.ts must exist (Plan 02)').not.toBeNull();

    const { REDACT_PATHS } = mod!;
    expect(REDACT_PATHS, 'REDACT_PATHS must be exported from src/logger.ts').toBeDefined();

    // Build a sibling pino instance piped to a buffer stream
    const { pino } = await import('pino');
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
        chunks.push(chunk);
        cb();
      },
    });

    const logger = pino(
      { level: 'info', redact: { paths: [...REDACT_PATHS], censor: '[Redacted]' } },
      sink,
    );

    logger.info({ token: 'abc123' }, 'test');
    // Allow synchronous flush
    await new Promise(r => setTimeout(r, 10));

    const line = chunks.map(b => b.toString()).join('').trim().split('\n')[0];
    const obj = JSON.parse(line);
    expect(obj.token).toBe('[Redacted]');
  });

  it('redacts nested authorization', async () => {
    const mod = await import('../src/logger.js').catch(() => null);
    expect(mod, 'src/logger.ts must exist (Plan 02)').not.toBeNull();

    const { REDACT_PATHS } = mod!;
    expect(REDACT_PATHS, 'REDACT_PATHS must be exported from src/logger.ts').toBeDefined();

    const { pino } = await import('pino');
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
        chunks.push(chunk);
        cb();
      },
    });

    const logger = pino(
      { level: 'info', redact: { paths: [...REDACT_PATHS], censor: '[Redacted]' } },
      sink,
    );

    logger.info({ headers: { authorization: 'Bearer xyz' } }, 'test');
    await new Promise(r => setTimeout(r, 10));

    const line = chunks.map(b => b.toString()).join('').trim().split('\n')[0];
    const obj = JSON.parse(line);
    expect(obj.headers.authorization).toBe('[Redacted]');
  });
});

describe('createBootstrapLogger', () => {
  it('constructs without transport and level is fatal', async () => {
    const mod = await import('../src/logger.js').catch(() => null);
    expect(mod, 'src/logger.ts must exist (Plan 02)').not.toBeNull();

    const logger = mod!.createBootstrapLogger();
    expect(logger).toBeDefined();
    expect(logger.level).toBe('fatal');
  });
});
