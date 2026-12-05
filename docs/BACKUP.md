# Backup and restore

MONARCH keeps everything in PostgreSQL. Two kinds of backup exist:

| Kind | How | Restorable in the app? |
| --- | --- | --- |
| Full database dump | `pg_dump` (below) | Yes, with `pg_restore` |
| Per-user JSON export | Settings > Download backup | No. It is for your records and portability; there is no JSON import yet |

Use the `pg_dump` route for disaster recovery.

## Create a backup

```bash
mkdir -p backups
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-monarch}" -d "${POSTGRES_DB:-monarch}" -Fc \
  > "backups/monarch-$(date +%Y-%m-%d-%H%M).dump"
```

The `-Fc` custom format is compressed and works with `pg_restore`. Store copies off the server, encrypted (for example `gpg --symmetric`) if they leave your control.

## Verify a backup

```bash
docker compose exec -T db pg_restore --list < backups/monarch-YYYY-MM-DD-HHMM.dump | head
```

A non-empty table of contents means the archive is readable. Do this after each backup run.

## Restore

Restore into a stopped API so no writes happen mid-restore:

```bash
docker compose stop api
docker compose exec -T db pg_restore -U "${POSTGRES_USER:-monarch}" -d "${POSTGRES_DB:-monarch}" \
  --clean --if-exists --no-owner < backups/monarch-YYYY-MM-DD-HHMM.dump
docker compose start api
```

To restore into an empty database instead, drop and recreate it first:

```bash
docker compose exec -T db dropdb -U "${POSTGRES_USER:-monarch}" "${POSTGRES_DB:-monarch}"
docker compose exec -T db createdb -U "${POSTGRES_USER:-monarch}" "${POSTGRES_DB:-monarch}"
```

## Recommended schedule

Nightly dumps, kept 14 days, plus one dump before every upgrade. A cron entry on the host:

```
15 2 * * * cd /opt/monarch && docker compose exec -T db pg_dump -U monarch -d monarch -Fc > backups/monarch-$(date +\%F).dump
```

## Restore test

Restore the newest dump into a scratch database once a month and open a few accounts. A backup you have never restored is not proven.
