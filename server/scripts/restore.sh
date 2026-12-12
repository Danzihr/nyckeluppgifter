#!/bin/bash
# Återställer en backup till en NY, tom databas. Skriver aldrig över en befintlig databas.
# Användning: restore.sh <backupfil> <hemlig-nyckelfil> <måldatabas-url>
# Måldatabasen ska vara skapad och tom, ägd av nu_owner, och rollerna ska finnas (sql/000_roles.sql).
set -euo pipefail
file="$1"; key="$2"; target="$3"
[ -f "$file.sha256" ] && sha256sum --check --quiet "$file.sha256"
n=$(psql "$target" -tAc "select count(*) from pg_tables where schemaname = 'public'")
[ "$n" = "0" ] || { echo "Måldatabasen är inte tom. Avbryter."; exit 1; }
age --decrypt --identity "$key" "$file" | pg_restore --dbname="$target" --exit-on-error --single-transaction
echo "återställd till måldatabasen"
