#!/usr/bin/env bash
# Writes one checked database dump and deletes dumps older than two weeks.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
keep_days=14
target="${HUSHBUG_BACKUPS:-$HOME/backups/hushbug}"
file="$target/hushbug-$(date -u +%Y%m%dT%H%M%SZ).dump"

mkdir -p "$target"
trap 'rm -f "$file.part"' EXIT
docker compose exec -T db pg_dump -U hushbug -Fc hushbug > "$file.part"
# This reads all data. --list would accept a dump that was cut off.
docker compose exec -T db pg_restore -f /dev/null < "$file.part"
mv "$file.part" "$file"
find "$target" -name 'hushbug-*.dump' -mtime +"$keep_days" -delete
echo "$(date -u +%FT%TZ) saved $file ($(du -h "$file" | cut -f1))"
