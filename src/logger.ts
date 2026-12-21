import { pino, type Logger } from 'pino';
import type { Config } from './config.js';

/** Redaction paths used at logger construction. Exported so tests can build
 *  a sibling pino instance attached to a buffer-backed stream. */
export const REDACT_PATHS: readonly string[] = [
  // Token-ish
  'token', 'apiKey', 'authorization',
  '*.token', '*.apiKey', '*.authorization',
  '*.headers.authorization', '*.headers.Authorization',
  // Payment URLs
  'paymentUrl', '*.paymentUrl',
  'comerza.url', '*.comerza.url',
  // PII
  'email', '*.email', 'phone', '*.phone',
  // Passwords / secrets — explicit leaf names (contains-wildcards unsupported by fast-redact)
  'password', '*.password',
  'secret', '*.secret',
  'clientSecret', '*.clientSecret',
];

/** Real logger built from validated config. */
export function createLogger(config: Config): Logger {
  const isDev = config.NODE_ENV === 'development';
  return pino({
    level: config.LOG_LEVEL,
    redact: { paths: [...REDACT_PATHS], censor: '[Redacted]' },
    ...(isDev
      ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l' } } }
      : {}),
  });
}

/** Pre-config bootstrap logger for the startup-failure path. NO transport
 *  — synchronous JSON to stdout — so process.exit(1) won't drop the log. */
export function createBootstrapLogger(): Logger {
  return pino({ level: 'fatal' });
}
