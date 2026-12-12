#!/bin/bash
# Krypterad backup av databasen. Körs en gång per dygn (systemd-timer på servern).
# Backupen krypteras med en publik nyckel (age). Servern kan alltså skriva backuper men inte läsa dem.
# Den hemliga nyckeln som låser upp dem förvaras utanför servern (lösenordshanterare).
#
# Miljövariabler (står i serverns miljöfil, aldrig i git):
#   BACKUP_DATABASE_URL   anslutning som databasägaren (nu_owner)
#   BACKUP_AGE_RECIPIENT  den publika nyckeln, börjar med age1
#   BACKUP_DIR            var filerna läggs
#   BACKUP_KEEP_DAYS      hur länge de sparas (14, enligt gallringsreglerna)
set -euo pipefail
: "${BACKUP_DATABASE_URL:?saknas}" "${BACKUP_AGE_RECIPIENT:?saknas}" "${BACKUP_DIR:?saknas}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
umask 077
mkdir -p "$BACKUP_DIR"
f="$BACKUP_DIR/nyckeluppgifter-$(date -u +%Y%m%d-%H%M%S).dump.age"
# Okrypterad data skrivs aldrig till disk: pg_dump går direkt in i krypteringen.
pg_dump --format=custom --dbname="$BACKUP_DATABASE_URL" | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" > "$f.tmp"
mv "$f.tmp" "$f"
sha256sum "$f" > "$f.sha256"
find "$BACKUP_DIR" -name 'nyckeluppgifter-*.dump.age*' -mtime +"$KEEP" -delete
echo "backup klar: $f ($(du -h "$f" | cut -f1))"
