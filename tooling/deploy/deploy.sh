#!/usr/bin/env bash
# Atomic artifact deploy for Neko-Router.
#
# Runs ON THE PRODUCTION VPS as root:
#   /opt/Neko-Router/deploy.sh [vX.Y.Z|latest]
#
# Downloads the static musl tarball from the GitHub release, verifies its
# checksum, backs up the SQLite database, switches the `current` symlink and
# restarts systemd. Rolls back automatically when the health check fails.

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/Neko-Router}"
SERVICE="${SERVICE:-neko-router}"
REPO="${REPO:-vryptt-ctrl/Neko-Router}"
VERSION="${1:-latest}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/health}"
ASSET_ARCH="${ASSET_ARCH:-linux-x86_64-musl}"

log() { printf '[deploy] %s\n' "$*"; }
die() { printf '[deploy] ERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root"
for bin in curl tar sha256sum systemctl; do
  command -v "$bin" >/dev/null || die "required command not found: $bin"
done

TAG="$VERSION"
if [ "$VERSION" = "latest" ]; then
  TAG="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" \
    | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n1)"
  [ -n "$TAG" ] || die "could not resolve the latest release"
fi
case "$TAG" in
  v*) ;;
  *) TAG="v$TAG" ;;
esac

ASSET="neko-router-${TAG}-${ASSET_ARCH}.tar.gz"
BASE="https://github.com/${REPO}/releases/download/${TAG}"

WORK="$(mktemp -d /tmp/neko-deploy.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT

log "downloading ${ASSET}"
curl -fsSL -o "$WORK/$ASSET" "$BASE/$ASSET" \
  || die "download failed (does ${TAG} include the static musl asset?)"
curl -fsSL -o "$WORK/$ASSET.sha256" "$BASE/$ASSET.sha256"
(cd "$WORK" && sha256sum -c "$ASSET.sha256")

tar -xzf "$WORK/$ASSET" -C "$WORK"
SRC="$WORK/neko-router-${TAG}-${ASSET_ARCH}"
[ -x "$SRC/neko-router" ] || die "archive does not contain the neko-router binary"

mkdir -p "$APP_DIR/releases" "$APP_DIR/backups"
RELEASE_DIR="$APP_DIR/releases/$TAG"
rm -rf "$RELEASE_DIR"
cp -a "$SRC" "$RELEASE_DIR"
chown -R neko:neko "$RELEASE_DIR" 2>/dev/null || true

PREVIOUS="$(readlink -f "$APP_DIR/current" 2>/dev/null || true)"

log "stopping $SERVICE"
systemctl stop "$SERVICE" || true

TS="$(date -u +%Y%m%d-%H%M%S)"
BACKUP_DIR="$APP_DIR/backups/$TS"
mkdir -p "$BACKUP_DIR"
shopt -s nullglob
for file in "$APP_DIR"/data/router.db*; do
  cp -a "$file" "$BACKUP_DIR/"
done
shopt -u nullglob
log "database backed up to $BACKUP_DIR"

ln -sfn "releases/$TAG" "$APP_DIR/current.new"
mv -Tf "$APP_DIR/current.new" "$APP_DIR/current"

log "starting $SERVICE"
systemctl start "$SERVICE"

healthy=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done

if [ "$healthy" -ne 1 ]; then
  log "health check failed; rolling back"
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    ln -sfn "$PREVIOUS" "$APP_DIR/current.new"
    mv -Tf "$APP_DIR/current.new" "$APP_DIR/current"
    systemctl restart "$SERVICE" || true
  else
    systemctl stop "$SERVICE" || true
  fi
  journalctl -u "$SERVICE" -n 60 --no-pager || true
  die "deploy failed (previous release restored, database backup at $BACKUP_DIR)"
fi

log "deployed $TAG (health OK)"

# Keep the most recent releases, never deleting the active one.
mapfile -t all_releases < <(ls -1dt "$APP_DIR"/releases/*/ 2>/dev/null || true)
if [ "${#all_releases[@]}" -gt "$KEEP_RELEASES" ]; then
  current_target="$(readlink -f "$APP_DIR/current" || true)"
  for old in "${all_releases[@]:$KEEP_RELEASES}"; do
    if [ "$(readlink -f "$old")" != "$current_target" ]; then
      rm -rf "$old"
    fi
  done
fi
