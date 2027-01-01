#!/usr/bin/env bash
# Copies the data to the database in another settings file and uses that database from then on.
# If a step fails, the app goes on with the current database.
set -euo pipefail
cd "$(dirname "$0")"
next="${1:?Usage: switch-database.sh <settings file in hosting/>}"
[[ -s "$next" && ! "$next" -ef .env ]] || { echo "Cannot use $next"; exit 1; }
[[ ! -e .env.switching ]] || { echo "An earlier switch was cut off. .env.switching has the settings from before it."; exit 1; }

undo() {
  echo "The switch failed. The app goes on with the current database."
  if [[ -e .env.switching ]]; then
    [[ -e "$next" ]] || mv .env "$next"
    mv .env.switching .env
  fi
  docker compose up -d --wait app < /dev/null
}
trap undo EXIT
docker compose stop app
./backup.sh
dump="$(ls -t "${HUSHBUG_BACKUPS:-$HOME/backups/hushbug}"/hushbug-*.dump | head -1)"
mv .env .env.switching
mv "$next" .env
./restore.sh "$dump" --switch
docker compose up -d --wait app < /dev/null
mv .env.switching .env.previous
trap - EXIT
echo "The app uses the new database. To go back with all data, run switch-database.sh .env.previous"
