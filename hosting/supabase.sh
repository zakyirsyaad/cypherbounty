#!/usr/bin/env bash
# Creates the app's own role in a Supabase project and writes the new settings to hosting/.env.supabase.
# The running app keeps its current database. Run it on the server, because it asks for the project's password.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if grep -q '^HUSHBUG_DB_HOST=' .env; then
  echo "The app already uses an outside database. A new password would lock it out."
  exit 1
fi

echo "In Supabase, click Connect, choose Session pooler and copy the connection string."
read -rp "Connection string: " address
pattern='^postgres(ql)?://postgres\.([a-z0-9]+):.*@([a-z0-9.-]+\.pooler\.supabase\.com):5432/postgres'
[[ "$address" =~ $pattern ]] || { echo "This isn't a session pooler address. It has port 5432 and a host that ends in pooler.supabase.com."; exit 1; }
ref="${BASH_REMATCH[2]}"
host="${BASH_REMATCH[3]}"
read -rsp "Database password of the project (not shown): " PGPASSWORD
echo
export PGPASSWORD

as() {
  docker compose run --rm -T -e PGHOST="$host" -e PGUSER="$1.$ref" -e PGPASSWORD -e PGDATABASE=postgres \
    -e PGSSLMODE=verify-full client psql -qAt -v ON_ERROR_STOP=1
}
password="$(openssl rand -hex 24)"
# Supabase can log this statement, so it gets a hash instead of the password.
hash="$(python3 -c '
import base64, hashlib, hmac, os, sys
password, salt = sys.stdin.read().strip().encode(), os.urandom(16)
salted = hashlib.pbkdf2_hmac("sha256", password, salt, 4096)
client = hashlib.sha256(hmac.digest(salted, b"Client Key", "sha256")).digest()
server = hmac.digest(salted, b"Server Key", "sha256")
print("SCRAM-SHA-256$4096:%s$%s:%s" % tuple(base64.b64encode(part).decode() for part in (salt, client, server)))
' <<< "$password")"
# The pooler ignores the search path that the app asks for, so the role has it.
as postgres <<SQL
SELECT 'CREATE ROLE hushbug' WHERE to_regrole('hushbug') IS NULL \gexec
ALTER ROLE hushbug LOGIN PASSWORD '$hash';
ALTER ROLE hushbug SET search_path = cipherbounty, pg_catalog;
GRANT CONNECT, CREATE ON DATABASE postgres TO hushbug;
SQL

PGPASSWORD="$password"
[[ "$(as hushbug <<< 'SHOW search_path;')" == "cipherbounty, pg_catalog" ]] || { echo "The new role can't be used."; exit 1; }
{
  grep -v '^HUSHBUG_DB_' .env
  echo "HUSHBUG_DB_HOST=$host"
  echo "HUSHBUG_DB_USER=hushbug.$ref"
  echo "HUSHBUG_DB_PASSWORD=$password"
  echo "HUSHBUG_DB_NAME=postgres"
  echo "HUSHBUG_DB_SSLMODE=verify-full"
} > .env.supabase
echo "Supabase is ready. The settings are in hosting/.env.supabase, and the app hasn't changed yet."
