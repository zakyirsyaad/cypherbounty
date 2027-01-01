#!/usr/bin/env bash
# Loads a dump next to the current data and shows what it holds. With --switch the app uses it from then on,
# and the previous data stays in the database under another name.
set -euo pipefail
dump="${1:?Usage: restore.sh <file.dump> [--switch]}"
[[ -r "$dump" ]] || { echo "Cannot read $dump"; exit 1; }
[[ -z "${2:-}" || "$2" == --switch ]] || { echo "Unknown option: $2"; exit 1; }
dump="$(cd "$(dirname "$dump")" && pwd)/$(basename "$dump")"
cd "$(dirname "$0")"
previous="cipherbounty_before_$(date -u +%Y%m%d%H%M%S)"
client() { docker compose run --rm -T client "$@"; }

sql="$(mktemp)"
trap 'rm -f "$sql"' EXIT
# Everything runs in one transaction, so the app sees either the old data or all of the new data.
{
  echo "BEGIN;"
  echo "SELECT 'ALTER SCHEMA cipherbounty RENAME TO $previous' WHERE to_regnamespace('cipherbounty') IS NOT NULL \gexec"
  client pg_restore -f - --no-owner --no-privileges < "$dump"
  for table in programs report_keys reports chain_events; do
    echo "SELECT '$table: ' || count(*) FROM cipherbounty.$table;"
  done
  # Old logins must not work on the restored data.
  echo "TRUNCATE cipherbounty.sessions, cipherbounty.challenges;"
  # A pooler can give this connection to the app later, and the dump empties the search path.
  echo "RESET ALL;"
  if [[ "${2:-}" == --switch ]]; then echo "COMMIT;"; else echo "ROLLBACK;"; fi
} > "$sql"
client psql -qAt -v ON_ERROR_STOP=1 < "$sql" | grep -E '^[a-z_]+: [0-9]+$'

if [[ "${2:-}" == --switch ]]; then
  echo "The app now uses this dump. Any previous data is in the schema $previous."
else
  echo "The dump is readable. Nothing changed. Add --switch to use it."
fi
