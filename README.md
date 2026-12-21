# Comerza Discord Pay Bot

A small Discord bot that lets an authorized cashier issue verified Comerza
payment links via a two-step `/setprice` -> `/confirmprice` flow. The
confirm step makes typo'd amounts impossible to send live.

## Features

- `/setprice <amount>` stores a pending price for the user in that channel (5-min TTL).
- `/confirmprice <amount>` must match the pending amount; returns a Pay LinkButton.
- Sliding-window rate limits per user per command.
- Atomic SQLite idempotency: no duplicate Comerza calls under concurrent confirms.
- Role + user-ID allowlist gate on every command; rejects DMs.
- Structured pino JSON logs with redaction.

## Local development quickstart

Requires Node 24+ and a Discord bot application (token + client ID + guild ID).

```bash
git clone <repo-url> comerza-bot
cd comerza-bot
npm ci
cp .env.example .env
# Edit .env: at minimum set DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID, ALLOWED_ROLE_NAME
# Leave USE_MOCK_PAYMENTS=true so no real payment credentials are needed for local dev
npm test
npm run register-commands   # one-time: registers /setprice + /confirmprice in your guild
npm run dev
```

For production deployment to an Oracle Cloud Always-Free ARM VM under systemd,
see [docs/DEPLOY.md](docs/DEPLOY.md).

## Environment variables

Mirrors `.env.example`. Required vars must be set before the bot starts; missing or
malformed vars cause a non-zero exit with a clear error.

| Variable | Required | Default | Description |
|---|---|---|---|
| `DISCORD_TOKEN` | yes | - | Bot token from the Discord Developer Portal. |
| `DISCORD_CLIENT_ID` | yes | - | Application (client) ID; used by `register-commands`. |
| `DISCORD_GUILD_ID` | yes | - | Target guild ID; commands register guild-scoped. |
| `DB_PATH` | no | `./data/bot.db` | SQLite file path; parent dir must be writable (WAL creates sibling files). |
| `LOG_LEVEL` | no | `info` | pino level: `trace`/`debug`/`info`/`warn`/`error`/`fatal`. |
| `NODE_ENV` | no | `production` | Standard Node env string. |
| `MIN_AMOUNT` | no | `1.00` | Lower bound for `/setprice` amount (VAL-02). |
| `MAX_AMOUNT` | no | `10000.00` | Upper bound; must be greater than MIN_AMOUNT. |
| `PENDING_TTL_MS` | no | `300000` | Pending price TTL in milliseconds (FLOW-05). |
| `RATE_LIMIT_SETPRICE_MAX` | no | `10` | Max `/setprice` invocations per window per user (ABUSE-01). |
| `RATE_LIMIT_SETPRICE_WINDOW_MS` | no | `60000` | Sliding-window length for `/setprice` in milliseconds. |
| `RATE_LIMIT_CONFIRMPRICE_MAX` | no | `10` | Max `/confirmprice` invocations per window per user (ABUSE-02). |
| `RATE_LIMIT_CONFIRMPRICE_WINDOW_MS` | no | `60000` | Sliding-window length for `/confirmprice` in milliseconds. |
| `USE_MOCK_PAYMENTS` | yes | - | Set `true` for local dev (no real payment creds needed); `false` requires NOWPayments key below. |
| `NOWPAYMENTS_API_KEY` | conditional | - | Required when `USE_MOCK_PAYMENTS=false`. NOWPayments API key (crypto payments). |
| `MOCK_COMERZA_MODE` | no | `success` | Mock client behavior: `success` / `transient_failure` / `invalid_request`. |
| `ALLOWED_ROLE_NAME` | yes | - | Discord role name (case-sensitive) whose members may use the commands (ACL-01). |
| `ALLOWED_USER_IDS` | no | (empty) | Comma-separated Discord user-ID allowlist; merged with role check. |

## Slash command registration

Slash commands are guild-scoped and registered manually (REG-01):

```bash
npm run register-commands
```

Re-run only when command definitions change.

## Production deployment

See [docs/DEPLOY.md](docs/DEPLOY.md) for the Oracle Cloud Ampere A1 systemd runbook.

## Testing

```bash
npm test          # full vitest suite
npm run typecheck # tsc --noEmit
npm run lint      # biome check
```
