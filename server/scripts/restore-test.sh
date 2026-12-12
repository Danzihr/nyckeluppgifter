#!/bin/bash
# Testar att backupen går att återställa: tar en backup, läser tillbaka den i en tillfällig databas
# och jämför antal rader i varje tabell, att radskydden (RLS) finns och att säkerhetsloggen är skyddad.
# Användning: restore-test.sh <hemlig-nyckelfil>    (samma miljövariabler som backup.sh, plus ADMIN_DATABASE_URL)
#   ADMIN_DATABASE_URL  anslutning som får skapa och ta bort databaser (postgres), mot databasen postgres
set -euo pipefail
key="$1"; here="$(cd "$(dirname "$0")" && pwd)"
: "${ADMIN_DATABASE_URL:?saknas}"
out=$("$here/backup.sh"); echo "$out"; file="${out#backup klar: }"; file="${file% (*}"
tmp="nu_restore_test"
src_db=$(psql "$BACKUP_DATABASE_URL" -tAc "select current_database()")
psql "$ADMIN_DATABASE_URL" -qc "drop database if exists $tmp" -c "create database $tmp owner nu_owner"
tgt="${BACKUP_DATABASE_URL%/*}/$tmp"
trap 'psql "$ADMIN_DATABASE_URL" -qc "drop database if exists $tmp"' EXIT
"$here/restore.sh" "$file" "$key" "$tgt"

q_counts="select string_agg(t || '=' || n, ' ' order by t) from (
  select table_name t, (xpath('/row/n/text()', query_to_xml('select count(*) n from public.' || quote_ident(table_name), false, true, '')))[1]::text n
    from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') x"
q_checks="select (select count(*) from pg_policies where schemaname = 'public') || ' radskydd, ' ||
  (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity) || ' tabeller med RLS, ' ||
  (select count(*) from pg_trigger where tgname = 'log_no_update') || ' loggskydd'"
a=$(psql "$BACKUP_DATABASE_URL" -tAc "$q_counts"); b=$(psql "$tgt" -tAc "$q_counts")
ca=$(psql "$BACKUP_DATABASE_URL" -tAc "$q_checks"); cb=$(psql "$tgt" -tAc "$q_checks")
echo "original ($src_db): $ca"; echo "återställd:          $cb"
if [ "$a" = "$b" ] && [ "$ca" = "$cb" ]; then echo "ÅTERSTÄLLNINGSTEST OK: alla tabeller har samma antal rader ($(echo "$a" | wc -w) tabeller)";
else echo "ÅTERSTÄLLNINGSTEST MISSLYCKADES"; diff <(tr ' ' '\n' <<<"$a") <(tr ' ' '\n' <<<"$b") || true; exit 1; fi
