# Backups and restores

Two mechanisms protect the production data on the home server. They cover
different failure modes and neither replaces the other.

| Mechanism                   | Trigger                                  | What it writes                                                            | Retention                                     |
| --------------------------- | ---------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------- |
| `deploy.sh` pre-deploy dump | every deploy, before the app switches    | `/opt/agentic-whiteboard/backups/pre-<tag>.sql.gz`                        | 3 newest, pruned by the deploy's cleanup step |
| `scripts/backup.sh` nightly | cron on the server, `03:00` UTC          | `/opt/backups/agentic-whiteboard/<stamp>.sql.gz` + MinIO media mirror     | 14 dumps                                      |

A pre-deploy dump captures production exactly as it was immediately before a
release, which is the dump to reach for when a deploy goes wrong. The nightly
run protects against loss between deploys: it runs whether or not anything was
deployed.

## What is backed up

- **PostgreSQL** - a full dump (schema + data) from the Supabase compose `db`
  service, gzipped.
- **Uploaded media** - the `media` bucket in the Supabase MinIO, mirrored to a
  second bucket, `media-backup`, in the same MinIO instance. The `minio-data`
  volume persists across container recreation, so the mirror survives deploys,
  restarts and upgrades.
- **Not backed up** - the server's env files (secrets), the Caddy/Cloudflare
  configuration, the app images (rebuildable from a commit) and the collab
  SQLite canvas volume (`agentic-whiteboard_canvas-data`).

The media mirror is a _true_ mirror: `mc mirror --remove` deletes objects from
the copy when they no longer exist in the live bucket. It gives a recovery
window for accidental deletion or overwrite; it is not a version archive.

## Install (done by `deploy.sh`)

`deploy.sh` uploads `backup.sh`, `restore.sh` and `lib.sh` to
`/opt/agentic-whiteboard/scripts/` during its config-sync step, so the scripts
always match the deployed commit. The stable directory matters: cron must not
point at a build directory, which deploy cleanup prunes.

The cron entry is installed once per server (see below) and only needs the
stable path.

## Usage

```
backup.sh --docker-compose [options]
  --backup-dir DIR   dump directory (default: /opt/backups/agentic-whiteboard)
  --keep N           number of dumps to retain (default: 14)
  --stamp STAMP      filename stamp instead of `date -u +%Y%m%d-%H%M%S`
  --dry-run          print every command without executing it
  --skip-media       skip the MinIO media mirror step
  --skip-offsite     skip the off-site rsync step
  --docker-compose   dump via `docker compose exec -T db pg_dump` and mirror
                     media through the MinIO container
  -h, --help         print the usage and exit
```

Run it from the directory holding the app compose file (on the server:
`/opt/agentic-whiteboard`). The script reads
`supabase/docker-compose.yml` and `supabase/docker-compose.prod.yml`, the same
way the deploy does.

```bash
# what would run tonight
cd /opt/agentic-whiteboard && bash scripts/backup.sh --docker-compose --dry-run

# a real run, right now
cd /opt/agentic-whiteboard && bash scripts/backup.sh --docker-compose
```

A run prints one line per step:

```
backup: wrote /opt/backups/agentic-whiteboard/20261221-030001.sql.gz (612K)
backup: rotated - removed 1 old dump(s), kept 14
backup: mirrored media to backup-src/media-backup
backup: BACKUP_OFFSITE_DIR unset - skipping off-site copy (set it to mirror dumps off this server)
backup: done - 14 dump(s) kept in /opt/backups/agentic-whiteboard
```

### Order of steps

1. **Dump** into `<dump>.partial`, then `gzip -t` and a non-empty check, and
   only then `mv` into place. A failed or interrupted dump leaves no
   `.sql.gz` behind, so rotation and the off-site copy never see a truncated
   file that looks restorable.
2. **Rotate** the local directory to the newest `--keep` dumps.
3. **Mirror** media (skipped with `--skip-media`).
4. **Off-site copy** (only when `BACKUP_OFFSITE_DIR` is set and
   `--skip-offsite` is not).

If the media mirror or the off-site copy fails, the script exits non-zero: the
dump is already safe on disk, but the stale copy is reported loudly rather than
silently.

### Media mirror details

The mirror runs inside the MinIO container (it ships `mc`) and authenticates
with that container's own `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`, so no
credential is written to the host, passed on a host command line, or added to
an env file.

| Variable        | Meaning                                   | Default                                        |
| --------------- | ----------------------------------------- | ---------------------------------------------- |
| `MEDIA_BUCKET`  | live media bucket                         | `media`                                        |
| `MC_MIRROR_DST` | `mc` destination for the mirror           | `backup-src/<MEDIA_BUCKET>-backup` (same MinIO) |
| `MC_ENDPOINT`   | MinIO endpoint as seen from the container | `http://127.0.0.1:9000`                        |
| `MEDIA_SERVICE` | compose service that provides `mc`        | `minio`                                        |

Setting `MC_MIRROR_DST` to a remote `mc` alias configured in that image (or to
any other `mc` path) moves the media copy off this host. `--skip-media` turns
the step off.

### Off-site copy (opt-in)

The dumps and the media mirror live on the same disk as the database. Setting
`BACKUP_OFFSITE_DIR` runs

```bash
rsync -a --delete "$BACKUP_DIR/" "$BACKUP_OFFSITE_DIR/"
```

after rotation. `--delete` keeps the destination a true mirror of the rotated
set, so it must be a **dedicated** folder. Leaving the variable unset (the
default) keeps everything on this host.

## Nightly cron (installed on duivenkamp)

```
# Nightly agentic-whiteboard backup: Postgres dump + rotation, MinIO media mirror.
# Runs after the konopskidev backup (02:30) so the dumps do not overlap.
0 3 * * * cd /opt/agentic-whiteboard && bash /opt/agentic-whiteboard/scripts/backup.sh --docker-compose >> /opt/backups/agentic-whiteboard-backup.log 2>&1
```

Check it after the first night:

```bash
tail -5 /opt/backups/agentic-whiteboard-backup.log
ls -lh /opt/backups/agentic-whiteboard/
docker exec supabase-minio sh -c 'export MC_CONFIG_DIR=/tmp/.mc; mc alias set backup-src http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc du backup-src/media-backup'
```

## Restore

`scripts/restore.sh` loads a dump into a database on the Supabase `db`
service. It refuses to touch a database that already holds tables unless
`--force` is passed, and the load itself is one transaction.

```
restore.sh <dump.sql[.gz]> --docker-compose [options]
  --docker-compose   restore through the Supabase compose db service
  --database NAME    target database (default: agentic_whiteboard_v2)
  --create           create the target database when it does not exist
  --force            drop and recreate the target database before loading
  --dry-run          print what would run without touching the database
  -h, --help         print the usage and exit
```

### Restore drill (run on a scratch database)

Proving the procedure before it is needed is the point; do this on the server,
never against the live database first.

```bash
cd /opt/agentic-whiteboard
DUMP="$(ls -t /opt/backups/agentic-whiteboard/*.sql.gz | head -1)"

# 1. load it into a throwaway database (created on demand)
bash scripts/restore.sh "$DUMP" --docker-compose --database agentic_whiteboard_drill --create

# 2. sanity-check the result
docker compose -f supabase/docker-compose.yml -f supabase/docker-compose.prod.yml \
  exec -T db psql -U supabase_admin -d agentic_whiteboard_drill -tAc \
  "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"

# 3. drop the scratch database
docker compose -f supabase/docker-compose.yml -f supabase/docker-compose.prod.yml \
  exec -T db dropdb -U supabase_admin --force agentic_whiteboard_drill
```

### Restoring production in place

After data loss, on the server, with the app stopped so nothing writes during
the load:

```bash
cd /opt/agentic-whiteboard
TAG=$(docker inspect agentic-whiteboard-web-1 --format '{{.Config.Image}}' | cut -d: -f2)
TAG="$TAG" docker compose down web agent collab
bash scripts/restore.sh /opt/backups/agentic-whiteboard/<stamp>.sql.gz \
  --docker-compose --force
TAG="$TAG" docker compose up -d --wait
```

`--force` drops and recreates the target database before the load starts, so
existing Supabase schemas do not collide with the dump. A pre-deploy dump
(`/opt/agentic-whiteboard/backups/pre-<tag>.sql.gz`) restores the same way.

### Restoring media

The DB dump only covers PostgreSQL. To put objects back from the mirror:

```bash
docker exec supabase-minio sh -c '
  export MC_CONFIG_DIR=/tmp/.mc
  mc alias set backup-src http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
  mc mirror --overwrite backup-src/media-backup backup-src/media'
```

Media rows in the database point at object keys, so restore the database first
(or restore both from the same night) to keep them consistent.

## Deploy cleanup

After a successful deploy, `scripts/deploy.sh` keeps the newest
`DEPLOY_KEEP_RELEASES` (default 3) images per service, excluding the `latest`
tag, and the same number of pre-deploy backups. It removes the older commit
tags and older `pre-*.sql.gz` files, prunes the server build cache, and removes
the local copies of the newly built images after they have been streamed to the
server. Every image is tagged both `<commit>` and `latest`.

## Known limits

- **Same host, same disk.** Neither the dumps nor the media mirror leave the
  server unless `BACKUP_OFFSITE_DIR` is set. A disk or host loss takes all
  three copies (live data, dumps, mirror).
- **Unencrypted.** Dumps contain user data; `/opt/backups` is not encrypted.
- **No media history.** The mirror tracks the live bucket, so an object
  overwritten more than one night ago has no older copy.
- **Canvas rooms are not backed up.** Collab keeps per-room SQLite files in the
  `agentic-whiteboard_canvas-data` volume; copy that volume separately if
  board content must survive server loss.
