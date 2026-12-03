#!/usr/bin/env bash
# Installs proton-backup for the current user: the Proton Drive CLI, the backup
# script with its daily systemd timer, and the status page on http://localhost:8765.
# Run it again after pulling changes; it only replaces what differs.
# "./install.sh --uninstall" removes everything except the config and the Drive session.
set -euo pipefail

cd "$(dirname "$0")"

# Official Proton Drive CLI. Checksums: https://proton.me/download/drive/cli/index.html
CLI_VERSION="0.9.0"
CLI_URL="https://proton.me/download/drive/cli/$CLI_VERSION/linux-x64/proton-drive"
CLI_SHA512="3533025ba69ae112b64e3e01fbcc1ad0688136a4043f6cf6a72886967d85fdcd9ec235479c2e113171614be5225bfba93427509a05ca5aa6071d924fa7e91ca8"

BIN="$HOME/.local/bin"
SHARE="$HOME/.local/share/backup-status"
UNITS="$HOME/.config/systemd/user"
APPS="$HOME/.local/share/applications"
CONFIG="$HOME/.config/proton-backup/folders.conf"

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -ne 0 ]] || die "run as your normal user, not as root"

# put SRC DEST MODE copies SRC to DEST unless it is already identical.
# Files are copied, not linked, so the clone can be moved or deleted afterwards.
put() {
  local src="$1" dest="$2" mode="$3"
  if cmp -s "$src" "$dest"; then
    return 0
  fi
  install -D -m "$mode" "$src" "$dest"
  log "installed $dest"
}

uninstall() {
  systemctl --user disable --now proton-backup.timer backup-status.service 2>/dev/null || true
  rm -f "$BIN/proton-backup" "$BIN/proton-backup-status" "$BIN/backup-status-server" "$BIN/proton-drive" \
    "$UNITS/proton-backup.service" "$UNITS/proton-backup.timer" "$UNITS/backup-status.service" \
    "$APPS/backup-status.desktop"
  rm -rf "$SHARE"
  systemctl --user daemon-reload
  log "removed proton-backup; kept $CONFIG and the Proton session in the keyring"
  log "sign out first with 'proton-drive auth logout' if you want the session gone too"
}

if [[ "${1:-}" == "--uninstall" ]]; then
  uninstall
  exit 0
fi
[[ $# -eq 0 ]] || die "usage: $0 [--uninstall]"

[[ "$(uname -m)" == x86_64 ]] || die "the Proton Drive CLI is only published for x86-64 Linux"

missing=()
for cmd in curl sha512sum flock jq python3 systemctl numfmt; do
  command -v "$cmd" >/dev/null || missing+=("$cmd")
done
[[ ${#missing[@]} -eq 0 ]] || die "missing commands: ${missing[*]} (on Debian/Ubuntu: sudo apt install curl jq python3 util-linux coreutils)"
systemctl --user show-environment >/dev/null 2>&1 || die "no systemd user session; log in to a desktop session and run this there"

# The CLI keeps its session in the Secret Service keyring (GNOME Keyring, KWallet).
if ! busctl --user status org.freedesktop.secrets >/dev/null 2>&1; then
  warn "no Secret Service keyring found on the session bus; 'proton-drive auth login' will likely fail"
fi

if [[ -x "$BIN/proton-drive" ]] && echo "$CLI_SHA512  $BIN/proton-drive" | sha512sum -c --quiet - 2>/dev/null; then
  log "proton-drive $CLI_VERSION already installed"
else
  tmp="$(mktemp)"
  trap 'rm -f "$tmp"' EXIT
  log "downloading proton-drive $CLI_VERSION"
  curl -fsSL --retry 3 -o "$tmp" "$CLI_URL"
  echo "$CLI_SHA512  $tmp" | sha512sum -c --quiet - || die "checksum mismatch for $CLI_URL"
  install -D -m 755 "$tmp" "$BIN/proton-drive"
  log "installed $BIN/proton-drive"
fi

put bin/proton-backup "$BIN/proton-backup" 755
put bin/proton-backup-status "$BIN/proton-backup-status" 755
put bin/backup-status-server "$BIN/backup-status-server" 755
for f in index.html app.js style.css; do
  put "share/backup-status/$f" "$SHARE/$f" 644
done
put applications/backup-status.desktop "$APPS/backup-status.desktop" 644
for unit in proton-backup.service proton-backup.timer backup-status.service; do
  put "systemd/$unit" "$UNITS/$unit" 644
done

if [[ ! -e "$CONFIG" ]]; then
  install -D -m 644 folders.conf.example "$CONFIG"
  log "created $CONFIG from the example"
fi

systemctl --user daemon-reload
systemctl --user enable --quiet backup-status.service
# Restart so a changed server script takes effect.
systemctl --user restart backup-status.service
log "status page running on http://localhost:8765"

case ":$PATH:" in
  *":$BIN:"*) ;;
  *) warn "$BIN is not on your PATH; add it to run proton-drive and proton-backup-status by name" ;;
esac

# The example points at folders that do not exist, so the timer would only fail.
if cmp -s folders.conf.example "$CONFIG"; then
  warn "edit $CONFIG to list your folders, then run ./install.sh again to enable the daily backup"
  exit 0
fi
if ! systemctl --user is-enabled --quiet proton-backup.timer; then
  systemctl --user enable --now proton-backup.timer
  log "enabled the daily backup (proton-backup.timer)"
fi
log "done; sign in with 'proton-drive auth login' if you have not yet"
