# Comerza Discord Pay Bot — Operator Deployment Runbook

This guide walks an operator through a fresh deployment of the bot to an Oracle Cloud Always-Free ARM (Ampere A1) VM running Ubuntu 22.04 LTS or 24.04 LTS. Follow the sections top to bottom; each step builds on the previous one. No prior context (RESEARCH.md, CONTEXT.md) is needed.

---

## Prerequisites

**Infrastructure**

- Oracle Cloud Always-Free ARM (Ampere A1) VM — Ubuntu 22.04 LTS or 24.04 LTS, 4 OCPU / 24 GB RAM tier works well.
- SSH key access and `sudo` privileges on the VM.
- The VM must have outbound internet access (Discord WebSocket + Comerza HTTPS — no inbound ports required).

**Discord bot application**

Before you deploy, create a Discord application and bot at <https://discord.com/developers/applications>. Have the following ready:

- Bot token (`DISCORD_TOKEN`)
- Application / client ID (`DISCORD_CLIENT_ID`)
- Target guild (server) ID (`DISCORD_GUILD_ID`)

**Comerza account**

Obtain a Comerza API key and base URL, or plan to run with `USE_MOCK_COMERZA=true` for a staging environment where no real payments are processed.

---

## Install Node 24

**Why:** The service unit file runs `/usr/bin/node` directly (not `npm start`, not `nvm`). NodeSource installs Node system-wide at that exact path. `build-essential` and `python3` are required because `better-sqlite3` may need to compile a native ARM64 addon from source — install these unconditionally so `npm ci` never fails midway.

```bash
# 1. Install system build dependencies (Pitfall 1: must be present before npm ci)
sudo apt-get update
sudo apt-get install -y build-essential python3 git curl ca-certificates

# 2. Add NodeSource APT repo for Node 24
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -

# 3. Install Node
sudo apt-get install -y nodejs

# 4. Verify
node --version   # expect: v24.x.x
which node       # expect: /usr/bin/node  ← must match ExecStart in unit file
```

---

## Create service user and directories

**Why:** Running the bot as a dedicated system user with no login shell limits blast radius if the process is ever compromised. The home directory doubles as the deployment root.

```bash
# Create a system account (no password, no login shell)
sudo useradd --system --home /opt/comerza-bot --shell /usr/sbin/nologin comerza

# Create the deployment directory and hand it to the service user
sudo mkdir -p /opt/comerza-bot
sudo chown comerza:comerza /opt/comerza-bot
```

The `--system` flag allocates a UID below 1000 (no interactive login). `/usr/sbin/nologin` is the shell — any direct login attempt exits immediately.

---

## Clone and build

**Why:** We clone directly into the service user's home so file ownership is consistent. `npm ci` installs exact versions from `package-lock.json` and triggers `better-sqlite3`'s native compile (using the `build-essential python3` packages from §Install Node 24). `npm run build` compiles TypeScript to `dist/index.js` — the actual executable ExecStart points to.

```bash
# Clone as the service user
sudo -u comerza git clone https://github.com/<your-org>/comerza-discord-pay-bot.git /opt/comerza-bot

# Install dependencies (ARM64 better-sqlite3 prebuild or source compile via apt deps)
cd /opt/comerza-bot
sudo -u comerza npm ci

# Compile TypeScript → dist/index.js
sudo -u comerza npm run build

# Create the SQLite data directory (Pitfall 5: WAL mode needs a writable parent dir)
sudo -u comerza mkdir -p /opt/comerza-bot/data
```

---

## Configure secrets

**Why:** Secrets are stored outside the git checkout in `/etc/comerza-bot.env`. The file is owned `root:comerza` mode `0640` — root can update it, the service user can read it, no one else can see it (Pitfall 4).

```bash
# Copy the template
sudo cp /opt/comerza-bot/.env.example /etc/comerza-bot.env

# Edit and fill in all required values
sudo $EDITOR /etc/comerza-bot.env

# Lock permissions
sudo chown root:comerza /etc/comerza-bot.env
sudo chmod 0640 /etc/comerza-bot.env

# Verify the service user can read it (Pitfall 4 check)
sudo -u comerza cat /etc/comerza-bot.env >/dev/null && echo OK
```

**Minimum required variables** (see README for the full env var reference table):

| Variable | Purpose |
|---|---|
| `DISCORD_TOKEN` | Bot authentication token |
| `DISCORD_CLIENT_ID` | Application ID for slash-command registration |
| `DISCORD_GUILD_ID` | Target guild (server) ID |
| `COMERZA_API_KEY` | Comerza API credential (omit if `USE_MOCK_COMERZA=true`) |
| `COMERZA_BASE_URL` | Comerza API base URL (omit if `USE_MOCK_COMERZA=true`) |
| `ALLOWED_ROLE_NAME` | Discord role whose members may invoke `/setprice` and `/confirmprice` |
| `USE_MOCK_COMERZA` | `true` for staging/testing, `false` for production |

The `EnvironmentFile=/etc/comerza-bot.env` directive in the service unit injects all `KEY=VALUE` lines as environment variables before the process starts. Never embed secrets in the unit file itself.

---

## Register slash commands

**Why:** Discord slash commands must be registered via the API once (or whenever command definitions change). This one-shot script reads the same env file the service uses.

```bash
# Source the env file so credentials are available, then run as service user
set -a
source /etc/comerza-bot.env
set +a

sudo -E -u comerza npm --prefix /opt/comerza-bot run register-commands
```

You should see a confirmation that the commands were registered with your guild. Only re-run this step when slash-command definitions change (new commands, renamed options, etc.).

---

## Install and start the service

**Why:** Copying the unit file into `/etc/systemd/system/` makes systemd aware of the service. `daemon-reload` picks up the new file. `enable --now` marks it to start at boot AND starts it immediately.

```bash
# Install the unit file
sudo cp /opt/comerza-bot/deploy/comerza-bot.service /etc/systemd/system/comerza-bot.service

# Lint-check the unit file (should exit 0 with no output)
sudo systemd-analyze verify /etc/systemd/system/comerza-bot.service

# Load the new unit and start the service
sudo systemctl daemon-reload
sudo systemctl enable --now comerza-bot
```

---

## Verify

Run these checks immediately after the first start and again after a reboot.

```bash
# 1. Basic status — expect "Active: active (running)"
systemctl status comerza-bot

# 2. Startup logs — look for pino JSON line: {"level":30,"msg":"bot ready",...}
journalctl -u comerza-bot -n 50

# 3. Restart-on-kill test (proves Restart=always is wired)
PID=$(systemctl show -p MainPID --value comerza-bot)
sudo kill -9 "$PID"
sleep 6
systemctl is-active comerza-bot   # must print: active

# 4. Reboot survival (proves systemctl enable worked)
sudo reboot
# — reconnect after ~60 seconds —
systemctl is-active comerza-bot   # must print: active
```

---

## Day-2: redeploy

Run these commands whenever a new version is ready to deploy.

```bash
# Pull latest code
sudo -u comerza git -C /opt/comerza-bot pull

# Re-install dependencies (handles any new/removed packages)
sudo -u comerza npm --prefix /opt/comerza-bot ci

# Recompile TypeScript
sudo -u comerza npm --prefix /opt/comerza-bot run build

# Restart the service to pick up the new dist/index.js
sudo systemctl restart comerza-bot
```

After restarting, run `systemctl status comerza-bot` to confirm it came back up cleanly.

---

## Day-2: logs

**Live tail** — watch the bot in real time:

```bash
journalctl -u comerza-bot -f
```

**Recent logs, JSON-parsed** — pino writes structured JSON; pipe through `jq` for readability:

```bash
journalctl -u comerza-bot --since "1 hour ago" -o cat | jq .
```

**Filter by severity** — level 40 = warn, 50 = error, 60 = fatal:

```bash
journalctl -u comerza-bot -o cat | jq 'select(.level >= 40)'
```

---

## Troubleshooting

### "Service restarts repeatedly with very low uptime"

**Pitfall 2:** `Restart=always` means systemd restarts the process regardless of exit code — even on a clean `process.exit(0)`. This is intentional: a crash should self-heal. Before assuming something is broken, check `journalctl -u comerza-bot -n 100` and look for the EXIT REASON to understand why the process exited.

### "npm ci fails with `gyp ERR! find Python`"

**Pitfall 1:** `better-sqlite3` needs to compile a native Node addon on ARM64. The apt packages `build-essential` and `python3` were not installed (or the install failed). Re-run:

```bash
sudo apt-get install -y build-essential python3
sudo -u comerza npm --prefix /opt/comerza-bot ci
```

### "Bot starts then immediately crashes with a Zod missing-env error"

**Pitfall 4:** The service user cannot read `/etc/comerza-bot.env`. Verify:

```bash
ls -la /etc/comerza-bot.env   # expect: -rw-r----- root comerza
sudo -u comerza cat /etc/comerza-bot.env >/dev/null && echo OK
```

Permissions must be `root:comerza 0640`. Fix with:

```bash
sudo chown root:comerza /etc/comerza-bot.env
sudo chmod 0640 /etc/comerza-bot.env
```

### "SQLITE_READONLY when writing a pending price"

**Pitfall 5:** The `data/` directory is not writable by the service user. Fix:

```bash
sudo chown -R comerza:comerza /opt/comerza-bot/data
```

### "First boot after reboot shows one DNS-failure log line"

**Pitfall 3:** Expected. The service starts before DNS is fully resolved. `Restart=always` + `RestartSec=5` means systemd restarts it within a few seconds and the second attempt succeeds. No action needed.

### "`/usr/bin/node: No such file or directory`"

NodeSource was not installed, or was installed with `nvm` (which puts `node` somewhere else). Re-run the §Install Node 24 section using the NodeSource script. Confirm `which node` returns `/usr/bin/node` before starting the service.
