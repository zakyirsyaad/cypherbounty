#!/usr/bin/env bash
# Loads a dump into a new database and shows what it holds. With --switch the app starts using it,
# and the previous database stays on the server under another name.
set -euo pipefail
dump="${1:?Usage: restore.sh <file.dump> [--switch]}"
[[ -r "$dump" ]] || { echo "Cannot read $dump"; exit 1; }
[[ -z "${2:-}" || "$2" == --switch ]] || { echo "Unknown option: $2"; exit 1; }
dump="$(cd "$(dirname "$dump")" && pwd)/$(basename "$dump")"
cd "$(dirname "$0")"
stamp="$(date -u +%Y%m%d%H%M%S)"
restored="hushbug_restored_$stamp"
sql() { docker compose exec -T db psql -qU hushbug -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }

finish() {
  sql postgres "DROP DATABASE IF EXISTS $restored"
  [[ -z "${stopped:-}" ]] || docker compose up -d app
}
trap finish EXIT

sql postgres "CREATE DATABASE $restored TEMPLATE template0"
docker compose exec -T db pg_restore -U hushbug --no-owner --no-privileges --exit-on-error -d "$restored" < "$dump"
for table in programs report_keys reports chain_events; do
  rows="$(sql "$restored" "SELECT count(*) FROM cipherbounty.$table")"
  echo "$table: $rows"
done

if [[ "${2:-}" != --switch ]]; then
  echo "The dump is readable. Nothing changed. Add --switch to use it."
  exit
fi
# Old logins must not work on the restored data.
sql "$restored" "TRUNCATE cipherbounty.sessions, cipherbounty.challenges"
stopped=yes
docker compose stop app
# One call is one transaction, so there is always a database named hushbug.
sql postgres "ALTER DATABASE hushbug RENAME TO hushbug_before_$stamp; ALTER DATABASE $restored RENAME TO hushbug"
docker compose up -d --wait app
trap - EXIT
echo "The app now uses this dump. The previous database is hushbug_before_$stamp."
