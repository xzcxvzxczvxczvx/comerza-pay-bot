import { loadConfig } from './config.js';
import { createLogger, createBootstrapLogger } from './logger.js';
import { openDatabase } from './db.js';
import { PendingPriceService } from './domain/pendingPriceService.js';
import { IdempotencyStore } from './domain/idempotencyStore.js';
import { RateLimiter } from './domain/rateLimiter.js';
import { createComerzaClient } from './comerza/factory.js';
import { createBot } from './bot.js';
import { PaymentWatchStore } from './notifier/paymentWatchStore.js';
import { startPaymentPoller } from './notifier/paymentPoller.js';

const result = loadConfig();

if (!result.ok) {
  const bootstrap = createBootstrapLogger();
  bootstrap.fatal({ event: 'config_invalid', problems: result.problems });
  // No transport → synchronous stdout write → safe to exit immediately.
  process.exit(1);
}

const { config } = result;
const logger = createLogger(config);

let db;
try {
  db = openDatabase(config.DB_PATH);
  const journalMode = db.pragma('journal_mode', { simple: true });
  logger.info(
    {
      event: 'config_loaded',
      node_env: config.NODE_ENV,
      log_level: config.LOG_LEVEL,
      db_path: config.DB_PATH,
      journal_mode: journalMode,
    },
    'scaffold ready',
  );
} catch (err) {
  logger.fatal({ event: 'db_open_failed', err }, 'failed to open database');
  process.exit(1);
}

const pending = new PendingPriceService(db, { ttlMs: config.PENDING_TTL_MS });
const idempotency = new IdempotencyStore(db);
// Two RateLimiter instances per Open Question 2 — windowMs/maxCount differ per command.
const rateLimiterSet = new RateLimiter(db, {
  windowMs: config.RATE_LIMIT_SETPRICE_WINDOW_MS,
  maxCount: config.RATE_LIMIT_SETPRICE_MAX,
});
const rateLimiterConfirm = new RateLimiter(db, {
  windowMs: config.RATE_LIMIT_CONFIRMPRICE_WINDOW_MS,
  maxCount: config.RATE_LIMIT_CONFIRMPRICE_MAX,
});
const comerza = createComerzaClient(config);
const paymentWatch = new PaymentWatchStore(db);

const bot = createBot({
  config,
  logger,
  pending,
  idempotency,
  rateLimiterSet,
  rateLimiterConfirm,
  comerza,
  paymentWatch,
  now: () => Date.now(),
});

try {
  await bot.login(config.DISCORD_TOKEN);
  logger.info({ event: 'bot_login_ok' }, 'logged in');
} catch (err) {
  logger.fatal({ event: 'bot_login_failed', err }, 'failed to login');
  process.exit(1);
}

if (config.NOTIFY_CHANNEL_ID) {
  startPaymentPoller({
    client: bot,
    store: paymentWatch,
    logger,
    notifyChannelId: config.NOTIFY_CHANNEL_ID,
    intervalMs: config.POLL_INTERVAL_MS,
    nowpaymentsApiKey: config.NOWPAYMENTS_API_KEY,
  });
  logger.info(
    { event: 'payment_poller_started', interval_ms: config.POLL_INTERVAL_MS, channel_id: config.NOTIFY_CHANNEL_ID },
    'payment poller started',
  );
}
// bot.login keeps the process alive via the gateway WebSocket — no idle Promise needed.
