#!/bin/bash
# Skapar databasrollerna och databasen om de saknas, och kör de SQL-filer som inte har körts än.
# Körs av installationen och av varje uppdatering, som root på servern.
set -euo pipefail
source /etc/nyckeluppgifter/owner.env    # NU_OWNER_PW, NU_APP_PW, NU_AUTH_PW, OWNER_DATABASE_URL
SQL="$(cd "$(dirname "$0")/../server/sql" && pwd)"
pg() { sudo -u postgres PGPORT="${PGPORT:-5432}" PGPASSWORD="${PGPASSWORD:-}" psql -qtA -v ON_ERROR_STOP=1 "$@"; }

if [ -z "$(pg -c "select 1 from pg_roles where rolname = 'nu_owner'")" ]; then
  pg -v owner_pw="$NU_OWNER_PW" -v app_pw="$NU_APP_PW" -v auth_pw="$NU_AUTH_PW" -f "$SQL/000_roles.sql"
fi
if [ -z "$(pg -c "select 1 from pg_database where datname = 'nyckeluppgifter'")" ]; then
  pg -c "create database nyckeluppgifter owner nu_owner"
  pg -d nyckeluppgifter -c "revoke all on schema public from public" -c "grant usage on schema public to nu_app, nu_auth"
fi
psql "$OWNER_DATABASE_URL" -qtA -v ON_ERROR_STOP=1 -c "create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())"
for f in "$SQL"/0[0-9][1-9]_*.sql; do
  n=$(basename "$f")
  if [ -z "$(psql "$OWNER_DATABASE_URL" -qtA -c "select 1 from schema_migrations where name = '$n'")" ]; then
    echo "kör $n"
    psql "$OWNER_DATABASE_URL" -q -v ON_ERROR_STOP=1 --single-transaction -f "$f" -c "insert into schema_migrations (name) values ('$n')"
  fi
done
