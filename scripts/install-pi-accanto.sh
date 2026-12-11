#!/bin/sh
# Installs or updates the Pi Accanto Chrome extension from GitHub Releases.
#
# Downloads the extension ZIP and SHA256SUMS for a release, verifies the
# checksum, extracts the extension into a permanent folder, keeps the
# previous folder as "<folder>.backup", and opens chrome://extensions
# when a browser command is available.
#
# Chrome does not allow a script to click "Load unpacked" for you. After
# this script finishes:
#   * First install: turn on Developer mode, choose Load unpacked, and
#     select the folder printed below.
#   * Update: choose Reload on the existing Pi Accanto card, then refresh
#     your webpages.
#
# Usage:
#   install-pi-accanto.sh [--version vX.Y.Z] [--install-dir DIR]
#                         [--check] [--dry-run] [--no-open]
set -eu

REPO="lsj5031/pi-accanto"
VERSION=""
INSTALL_DIR=""
CHECK_ONLY=0
DRY_RUN=0
NO_OPEN=0

usage() {
  printf '%s\n' "Usage: install-pi-accanto.sh [--version vX.Y.Z] [--install-dir DIR] [--check] [--dry-run] [--no-open]"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --version)
      [ "$#" -ge 2 ] || { echo "error: --version needs a value" >&2; exit 2; }
      VERSION="$2"; shift 2 ;;
    --install-dir)
      [ "$#" -ge 2 ] || { echo "error: --install-dir needs a value" >&2; exit 2; }
      INSTALL_DIR="$2"; shift 2 ;;
    --check) CHECK_ONLY=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --no-open) NO_OPEN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "error: unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$(uname -s 2>/dev/null || echo unknown)" in
  Darwin) DEFAULT_INSTALL_DIR="$HOME/Library/Application Support/PiAccanto/extension" ;;
  *)      DEFAULT_INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/pi-accanto/extension" ;;
esac
INSTALL_DIR="${INSTALL_DIR:-$DEFAULT_INSTALL_DIR}"
BACKUP_DIR="$INSTALL_DIR.backup"
STATE_PATH="$INSTALL_DIR.install.json"
BASE_URL="https://github.com/$REPO/releases"

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "error: '$1' is required but was not found in PATH." >&2
    exit 1
  }
}

resolve_tag() {
  if [ -n "$VERSION" ]; then
    case "$VERSION" in v*) ;; *) VERSION="v$VERSION" ;; esac
    case "$VERSION" in
      v[0-9]*.[0-9]*.[0-9]*) ;;
      *) echo "error: invalid version '$VERSION' (expected a release tag such as v0.5.1)" >&2; exit 2 ;;
    esac
    printf '%s\n' "$VERSION"
    return
  fi
  require_cmd curl
  effective_url="$(curl -fsSL -o /dev/null -w '%{url_effective}' "$BASE_URL/latest")"
  printf '%s\n' "${effective_url##*/}"
}

installed_version() {
  if [ -f "$INSTALL_DIR/manifest.json" ]; then
    sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$INSTALL_DIR/manifest.json" | head -n 1
  fi
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    echo "error: sha256sum or shasum is required but was not found." >&2
    exit 1
  fi
}

TAG="$(resolve_tag)"
case "$TAG" in
  v[0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "error: could not resolve a release tag (got '$TAG')." >&2; exit 1 ;;
esac
EXPECTED_VERSION="${TAG#v}"
ZIP_NAME="pi-accanto-$EXPECTED_VERSION.zip"
ZIP_URL="$BASE_URL/download/$TAG/$ZIP_NAME"
SUMS_URL="$BASE_URL/download/$TAG/SHA256SUMS"
CURRENT_VERSION="$(installed_version)"

printf 'Pi Accanto installer\n'
printf '  Latest release : %s\n' "$TAG"
if [ -n "$CURRENT_VERSION" ]; then
  printf '  Installed here : %s (%s)\n' "$CURRENT_VERSION" "$INSTALL_DIR"
else
  printf '  Installed here : not installed (%s)\n' "$INSTALL_DIR"
fi

if [ "$DRY_RUN" -eq 1 ]; then
  printf 'Dry run; nothing will be downloaded or changed.\n'
  printf '  ZIP asset      : %s\n' "$ZIP_URL"
  printf '  Checksums      : %s\n' "$SUMS_URL"
  printf '  Install folder : %s\n' "$INSTALL_DIR"
  printf '  Backup folder  : %s\n' "$BACKUP_DIR"
  exit 0
fi

if [ "$CHECK_ONLY" -eq 1 ]; then
  if [ "$CURRENT_VERSION" = "$EXPECTED_VERSION" ]; then
    printf 'Status: this folder is already at %s. Nothing was downloaded.\n' "$TAG"
  else
    printf 'Status: run this installer without --check to install %s.\n' "$TAG"
  fi
  exit 0
fi

require_cmd curl
require_cmd unzip

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/pi-accanto-install.XXXXXX")"
PARENT_DIR="$(dirname "$INSTALL_DIR")"
STAGING_DIR="$PARENT_DIR/.$(basename "$INSTALL_DIR").staging.$$"
cleanup() {
  rm -rf "$WORK_DIR" "$STAGING_DIR"
}
trap cleanup EXIT INT TERM

printf 'Downloading %s ...\n' "$ZIP_NAME"
curl -fsSL --retry 3 -o "$WORK_DIR/$ZIP_NAME" "$ZIP_URL"
curl -fsSL --retry 3 -o "$WORK_DIR/SHA256SUMS" "$SUMS_URL"

EXPECTED_HASH="$(awk -v name="$ZIP_NAME" '$2 == name || $2 == "*"name {print $1; exit}' "$WORK_DIR/SHA256SUMS")"
[ -n "$EXPECTED_HASH" ] || { echo "error: SHA256SUMS has no entry for $ZIP_NAME" >&2; exit 1; }
ACTUAL_HASH="$(sha256_file "$WORK_DIR/$ZIP_NAME")"
[ "$ACTUAL_HASH" = "$EXPECTED_HASH" ] || {
  echo "error: checksum mismatch (SHA256SUMS: $EXPECTED_HASH, download: $ACTUAL_HASH). Nothing was installed." >&2
  exit 1
}
printf 'Checksum verified.\n'

mkdir -p "$PARENT_DIR" "$STAGING_DIR"
unzip -q -o "$WORK_DIR/$ZIP_NAME" -d "$STAGING_DIR"
[ -f "$STAGING_DIR/manifest.json" ] || { echo "error: the downloaded ZIP did not contain manifest.json at its root" >&2; exit 1; }
STAGED_VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$STAGING_DIR/manifest.json" | head -n 1)"
[ "$STAGED_VERSION" = "$EXPECTED_VERSION" ] || {
  echo "error: downloaded manifest version '$STAGED_VERSION' does not match release $TAG" >&2
  exit 1
}

MOVED_ASIDE=0
if [ -e "$BACKUP_DIR" ]; then
  rm -rf "$BACKUP_DIR"
fi
if [ -e "$INSTALL_DIR" ]; then
  mv "$INSTALL_DIR" "$BACKUP_DIR"
  MOVED_ASIDE=1
fi

if ! mv "$STAGING_DIR" "$INSTALL_DIR"; then
  if [ "$MOVED_ASIDE" -eq 1 ] && [ ! -e "$INSTALL_DIR" ]; then
    mv "$BACKUP_DIR" "$INSTALL_DIR" || true
  fi
  echo "error: could not move the staged extension into place. Close Chrome and run this installer again." >&2
  exit 1
fi

printf '{\n  "version": "%s",\n  "tag": "%s",\n  "sha256": "%s",\n  "installDir": "%s",\n  "installedAt": "%s"\n}\n' \
  "$EXPECTED_VERSION" "$TAG" "$ACTUAL_HASH" "$INSTALL_DIR" "$(date -u '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null || printf 'unknown')" > "$STATE_PATH" || true

printf '\nInstalled Pi Accanto %s in:\n  %s\n' "$TAG" "$INSTALL_DIR"
if [ -e "$BACKUP_DIR" ]; then
  printf 'Previous version kept at:\n  %s\n' "$BACKUP_DIR"
fi
printf '\nNext steps in Chrome:\n'
printf '  1. chrome://extensions opens when a browser command is available (enable Developer mode on first install).\n'
if [ -n "$CURRENT_VERSION" ]; then
  printf '  2. Click Reload on the Pi Accanto card, then refresh your webpages.\n'
else
  printf '  2. Click Load unpacked and select the folder above.\n'
fi
printf '  3. Open a normal webpage and click Pi Accanto.\n'

if [ "$NO_OPEN" -eq 0 ]; then
  case "$(uname -s 2>/dev/null || echo unknown)" in
    Darwin)
      if command -v open >/dev/null 2>&1; then
        open -a "Google Chrome" "chrome://extensions/" >/dev/null 2>&1 || true
      fi
      ;;
    *)
      if command -v google-chrome >/dev/null 2>&1; then
        google-chrome "chrome://extensions/" >/dev/null 2>&1 &
      elif command -v chromium >/dev/null 2>&1; then
        chromium "chrome://extensions/" >/dev/null 2>&1 &
      elif command -v xdg-open >/dev/null 2>&1; then
        xdg-open "chrome://extensions/" >/dev/null 2>&1 || true
      fi
      ;;
  esac
fi

trap - EXIT INT TERM
cleanup