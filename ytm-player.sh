#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CMD="${1:-install}"
if [ "$#" -gt 0 ]; then
  shift
fi

INSTALL_CTL_LOCAL="$SCRIPT_DIR/ytmctl.mjs"
if [ "$(id -u)" -eq 0 ]; then
  INSTALL_CTL_SYS="/opt/ytm-player/app/ytmctl.mjs"
else
  INSTALL_CTL_SYS="${XDG_DATA_HOME:-$HOME/.local/share}/ytm-player/app/ytmctl.mjs"
fi

run_pkg_install() {
  local sudo_cmd=""
  [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1 && sudo_cmd="sudo"

  if command -v apt-get >/dev/null 2>&1; then
    $sudo_cmd apt-get update -y
    $sudo_cmd apt-get install -y "$@"
  elif command -v dnf >/dev/null 2>&1; then
    $sudo_cmd dnf install -y "$@"
  elif command -v yum >/dev/null 2>&1; then
    $sudo_cmd yum install -y "$@"
  elif command -v pacman >/dev/null 2>&1; then
    $sudo_cmd pacman -Sy --noconfirm "$@"
  elif command -v zypper >/dev/null 2>&1; then
    $sudo_cmd zypper install -y "$@"
  elif command -v apk >/dev/null 2>&1; then
    $sudo_cmd apk add --no-cache "$@"
  elif command -v brew >/dev/null 2>&1; then
    brew install "$@"
  else
    echo "[YTM Player] No supported package manager found to install: $*" >&2
    return 1
  fi
}

ensure_node_and_deps() {
  local need_node=0
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    need_node=1
  elif ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" >/dev/null 2>&1; then
    need_node=1
  fi

  if [ "$need_node" -eq 1 ]; then
    echo "[YTM Player] Installing Node.js 18+ and npm..."
    if command -v apt-get >/dev/null 2>&1; then
      run_pkg_install curl ca-certificates
      if [ "$(id -u)" -eq 0 ]; then
        curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
        apt-get install -y nodejs
      elif command -v sudo >/dev/null 2>&1; then
        curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
        sudo apt-get install -y nodejs
      else
        run_pkg_install nodejs npm
      fi
    elif command -v brew >/dev/null 2>&1; then
      run_pkg_install node
    elif command -v apk >/dev/null 2>&1; then
      run_pkg_install nodejs npm
    else
      run_pkg_install nodejs npm || run_pkg_install nodejs
    fi
  fi

  if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "[YTM Player] Installing ffmpeg (optional, best-effort)..."
    run_pkg_install ffmpeg || true
  fi
}

CTL_PATH="$INSTALL_CTL_LOCAL"
if [ ! -f "$CTL_PATH" ] && [ -f "$INSTALL_CTL_SYS" ]; then
  CTL_PATH="$INSTALL_CTL_SYS"
fi

if [ "$CMD" = "install" ]; then
  ensure_node_and_deps
fi

if command -v node >/dev/null 2>&1 && [ -f "$CTL_PATH" ]; then
  exec node "$CTL_PATH" "$CMD" "$@"
else
  echo "[YTM Player] node or ytmctl.mjs missing. Run './ytm-player.sh install'." >&2
  exit 1
fi
