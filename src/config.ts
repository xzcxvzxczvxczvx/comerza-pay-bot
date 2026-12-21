import { z } from 'zod';

// Snowflake = 17–20 digit numeric string (Discord's ID format).
const snowflake = z.string().regex(/^\d{17,20}$/, 'must be a numeric snowflake');

// Decimal amount with 0–2 fractional digits (e.g. "1", "1.5", "1.50").
const amountString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'must match ^\\d+(\\.\\d{1,2})?$');

const ConfigSchema = z
  .object({
    DISCORD_TOKEN: z.string().min(1, 'must be a non-empty string'),
    DISCORD_CLIENT_ID: snowflake,
    DISCORD_GUILD_ID: snowflake,
    DB_PATH: z.string().min(1).default('./data/bot.db'),
    LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).optional(),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
    // Phase 2 — Domain
    MIN_AMOUNT: amountString.default('1.00'),
    MAX_AMOUNT: amountString.default('10000.00'),
    PENDING_TTL_MS: z.coerce.number().int().positive().default(300000),
    RATE_LIMIT_SETPRICE_MAX: z.coerce.number().int().positive().default(10),
    RATE_LIMIT_SETPRICE_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    RATE_LIMIT_CONFIRMPRICE_MAX: z.coerce.number().int().positive().default(10),
    RATE_LIMIT_CONFIRMPRICE_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    // Phase 3 — Payments (Stripe for cards, NOWPayments for crypto)
    USE_MOCK_PAYMENTS: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true'),
    NOWPAYMENTS_API_KEY: z.string().min(1).optional(),
    NOTIFY_CHANNEL_ID: snowflake.optional(),
    POLL_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
    MOCK_COMERZA_MODE: z
      .enum(['success', 'transient_failure', 'invalid_request'])
      .default('success'),
    // Phase 4 — Access control
    ALLOWED_ROLE_NAME: z.string().min(1, 'must be a non-empty string'),
    ALLOWED_USER_IDS: z
      .string()
      .default('')
      .transform((s) => s.split(',').map((t) => t.trim()).filter(Boolean))
      .pipe(z.array(snowflake)),
  })
  .refine((data) => Number(data.MAX_AMOUNT) > Number(data.MIN_AMOUNT), {
    message: 'MAX_AMOUNT must be greater than MIN_AMOUNT',
    path: ['MAX_AMOUNT'],
  })
  .superRefine((data, ctx) => {
    if (data.USE_MOCK_PAYMENTS === false) {
      for (const k of ['NOWPAYMENTS_API_KEY'] as const) {
        if (!data[k] || data[k]!.length === 0) {
          ctx.addIssue({
            code: 'custom',
            message: 'required when USE_MOCK_PAYMENTS=false',
            path: [k],
          });
        }
      }
    }
  });

export type Config = z.infer<typeof ConfigSchema> & { LOG_LEVEL: string };

export type ConfigProblem = {
  var: string;
  kind: 'missing' | 'invalid';
  message: string;
};

export type ConfigResult =
  | { ok: true; config: Config }
  | { ok: false; problems: ConfigProblem[] };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ConfigResult {
  const parsed = ConfigSchema.safeParse(env);

  if (!parsed.success) {
    const problems: ConfigProblem[] = parsed.error.issues.map((issue) => {
      const varName = String(issue.path[0] ?? '<root>');
      // zod 4 reports missing required keys as invalid_type with message containing
      // "received undefined". The `received` field is not directly on the issue
      // object in zod 4 — detect missing by checking the message.
      const isMissing =
        (issue.code === 'invalid_type' && issue.message.includes('received undefined')) ||
        (issue.code === 'custom' && issue.message === 'required when USE_MOCK_PAYMENTS=false');
      return {
        var: varName,
        kind: isMissing ? 'missing' : 'invalid',
        message: issue.message,
      };
    });
    return { ok: false, problems };
  }

  // Resolve effective LOG_LEVEL: env wins; else debug in dev, info elsewhere.
  const effectiveLogLevel =
    parsed.data.LOG_LEVEL ?? (parsed.data.NODE_ENV === 'development' ? 'debug' : 'info');

  return {
    ok: true,
    config: { ...parsed.data, LOG_LEVEL: effectiveLogLevel },
  };
}
