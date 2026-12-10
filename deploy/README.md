# Production deployment

Target: the production VPS running `neko-router.service`.

## Current state (inspected 2026-12-10)

| Item | Value |
|---|---|
| OS | AlmaLinux 9.9, x86_64 |
| glibc | 2.34 |
| RAM | 256 MB |
| Disk | 44 GB free |
| Installed runtimes | `bun` only (no `cargo`, no Docker) |
| Service | `neko-router.service`, user `neko`, `ExecStart=/usr/local/bin/bun src/index.ts` |
| Code | git checkout at `/opt/Neko-Router` (old pre-Rust commit) |
| Data | `/opt/Neko-Router/data/router.db` (+ `-wal`, `-shm`) |

`git pull` is **no longer a safe update method**: `main` is now Rust-only and
`src/index.ts` no longer exists. The VPS also cannot build Rust comfortably
(256 MB RAM), and the glibc there is older than the GitHub runner's.

## Recommended method: artifact deploy with atomic symlink

Build once in CI, ship a fully static binary, never build on the VPS.

```
GitHub Actions (tag vX.Y.Z)
  └─ Release workflow
       ├─ static musl binary + dashboard tarball  → GitHub Release asset
       └─ GHCR image                              → optional Docker path

VPS
  /opt/Neko-Router/
  ├── data/router.db              # persistent, never replaced by deploys
  ├── .env                        # local overrides (read by systemd)
  ├── deploy.sh                   # this directory
  ├── backups/<timestamp>/         # DB copies taken before every deploy
  ├── releases/
  │   ├── v0.1.1/
  │   └── v0.2.0/
  └── current -> releases/v0.2.0   # switched atomically
```

`deploy.sh`:

1. resolves the requested tag (or the latest release),
2. downloads `neko-router-vX.Y.Z-linux-x86_64-musl.tar.gz` + `.sha256`,
3. verifies the checksum and extracts to `releases/vX.Y.Z`,
4. stops the service and copies `router.db*` to `backups/<timestamp>/`,
5. switches `current` with `ln` + `mv -Tf` (atomic rename),
6. starts the service and polls `/health` for up to 60 s,
7. on failure re-points `current` to the previous release and restarts,
8. keeps the last 5 releases.

The Rust binary runs the SQLite migrations on startup, so no separate step is
needed. Rolling back the binary to an older schema works for additive
migrations; the database backup is the escape hatch.

## One-time migration (from the Bun setup)

Run as root on the VPS **after** a release with the musl asset exists
(`v0.1.1` or later):

```bash
# 1. Create the deployment layout (keep the existing data directory!)
mkdir -p /opt/Neko-Router/{releases,backups}

# 2. Install the deploy script and the new unit
install -m 755 deploy.sh /opt/Neko-Router/deploy.sh
install -m 644 neko-router.service /etc/systemd/system/neko-router.service
systemctl daemon-reload

# 3. Make sure the service user owns the data
chown -R neko:neko /opt/Neko-Router/data

# 4. Deploy the first Rust release (stops Bun, backs up the DB, starts Rust)
/opt/Neko-Router/deploy.sh v0.1.1

# 5. Verify
systemctl status neko-router --no-pager
curl -fsS http://127.0.0.1:3000/health
```

After verification, the old TypeScript checkout inside `/opt/Neko-Router`
(`src/`, `node_modules/`, `package.json`, ...) can be moved away or deleted.
**Never delete `data/`.**

## Everyday use

```bash
# Deploy the latest published release
/opt/Neko-Router/deploy.sh

# Deploy a specific version
/opt/Neko-Router/deploy.sh v0.2.0

# Roll back (re-points the symlink; the DB backup stays untouched)
/opt/Neko-Router/deploy.sh v0.1.1
```

Manual rollback without a deploy:

```bash
ln -sfn releases/v0.1.1 /opt/Neko-Router/current.new
mv -Tf /opt/Neko-Router/current.new /opt/Neko-Router/current
systemctl restart neko-router
```

If a bad version migrated the database in a non-additive way, stop the
service and restore from `/opt/Neko-Router/backups/<timestamp>/`.

## Automation (optional)

`.github/workflows/deploy.yml` can run the deploy automatically after a release
is published (or manually from the Actions tab). Configure these repository
secrets:

| Secret | Value |
|---|---|
| `VPS_HOST` | `103.167.132.18` |
| `VPS_PORT` | `3022` |
| `VPS_USER` | `root` (or a dedicated deploy user) |
| `VPS_SSH_KEY` | private key allowed to log in to the VPS |

The `production` environment can be configured with required reviewers so the
deploy waits for approval.

## Alternatives considered

- **`git pull` + restart** (current habit): breaks now that the backend is Rust,
  requires a toolchain and a full build on a 256 MB machine.
- **Docker on the VPS**: the GHCR image exists, but Docker is not installed and
  the daemon overhead is significant on 256 MB.
- **Build Rust on the VPS**: release builds do not fit in 256 MB reliably.
- **Upload the binary by scp**: works, but has no checksum, no atomic switch and
  no automatic rollback; the deploy script covers those.
