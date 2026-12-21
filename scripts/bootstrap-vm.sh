#!/usr/bin/env bash
# One-shot bootstrap for a fresh Ubuntu VM.
#
# Prereqs (do these manually before running):
#   1. SSH into the new VM as root.
#   2. scp two files into /tmp/:
#        - comerza-bot.tar.gz   (project tarball; same one we use for redeploys)
#        - comerza-bot.env      (filled-in env file with all secrets)
#   3. curl this script onto the VM and run it as root:
#        bash /tmp/bootstrap-vm.sh
#
# Idempotent — safe to re-run.

set -euo pipefail

TARBALL=${TARBALL:-/tmp/comerza-bot.tar.gz}
ENVFILE_SRC=${ENVFILE_SRC:-/tmp/comerza-bot.env}
INSTALL_DIR=/opt/comerza-bot
ENVFILE_DST=/etc/comerza-bot.env
SERVICE=comerza-bot

[[ -f "$TARBALL" ]]    || { echo "missing $TARBALL — scp it first"; exit 1; }
[[ -f "$ENVFILE_SRC" ]] || { echo "missing $ENVFILE_SRC — scp it first"; exit 1; }

echo "==> Installing system packages"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \
  build-essential python3 git curl ca-certificates

echo "==> Installing Node.js if missing"
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs
fi
node --version

echo "==> Creating service user"
id comerza >/dev/null 2>&1 || \
  useradd --system --home "$INSTALL_DIR" --shell /usr/sbin/nologin comerza

mkdir -p "$INSTALL_DIR"
chown comerza:comerza "$INSTALL_DIR"

echo "==> Extracting code"
cd "$INSTALL_DIR"
tar -xzf "$TARBALL"
chown -R comerza:comerza "$INSTALL_DIR"
sudo -u comerza mkdir -p "$INSTALL_DIR/data"

echo "==> Installing npm deps"
sudo -u comerza npm ci --omit=dev --no-audit --no-fund

echo "==> Building TypeScript (if dist/ not bundled)"
if [[ ! -f "$INSTALL_DIR/dist/index.js" ]]; then
  sudo -u comerza npm install --no-save --no-audit --no-fund typescript
  sudo -u comerza npx tsc
fi

echo "==> Installing env file"
cp "$ENVFILE_SRC" "$ENVFILE_DST"
chown root:comerza "$ENVFILE_DST"
chmod 0640 "$ENVFILE_DST"

echo "==> Installing systemd unit"
cp "$INSTALL_DIR/deploy/comerza-bot.service" "/etc/systemd/system/$SERVICE.service"
systemd-analyze verify "/etc/systemd/system/$SERVICE.service"
systemctl daemon-reload
systemctl enable --now "$SERVICE"

echo "==> Registering Discord slash commands (one-time)"
set -a; . "$ENVFILE_DST"; set +a
sudo -E -u comerza npm --prefix "$INSTALL_DIR" run register-commands || \
  echo "WARN: register-commands failed (rerun manually if needed)"

sleep 3
systemctl status "$SERVICE" --no-pager | head -15
echo
echo "==> Done. Tail logs with: journalctl -u $SERVICE -f"
