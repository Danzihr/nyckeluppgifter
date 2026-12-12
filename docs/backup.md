# Backup och återställning

## Så fungerar det
- **Varje natt** tar servern en backup av hela databasen (`server/scripts/backup.sh`).
- **Krypteringen:** backupen krypteras med en *publik* nyckel innan den skrivs till disk. Servern kan alltså skapa backuper men inte läsa dem. Om servern blir kapad kan ingen läsa de gamla backuperna.
- **Hur länge:** backuperna sparas i **14 dagar** och raderas sedan, enligt gallringsreglerna.
- **Var de ligger:**
  - på servern;
  - en kopia på en annan plats hos samma leverantör, i ett annat datacenter [bestäms när servern beställs].
  - Leverantören tar dessutom egna backuper av databasen.
- **Om koden i backuperna:** de innehåller aldrig nyckelkoder eller bilder av låsscheman, eftersom sådant aldrig sparas.

## Det här måste du förvara (i en lösenordshanterare, inte i mejl eller chatt)
1. **Backupnyckeln** (den hemliga delen, börjar med `AGE-SECRET-KEY-`). Den låser upp backuperna.
2. **DATA_KEY.** Den låser upp underskrifter och tvåfaktorhemligheter i databasen.

**Utan dem går en backup inte att använda.** Båda skapas när servern sätts upp. Du sparar dem själv, och sedan raderas backupnyckeln från servern.

## Återställningstest
`server/scripts/restore-test.sh`:
- tar en ny backup och låser upp den med backupnyckeln;
- läser in den i en tillfällig databas;
- kontrollerar att varje tabell har lika många rader som originalet;
- kontrollerar att radskydden och skyddet av säkerhetsloggen finns kvar.

**Testat 2026-12-12 med testdata, lokalt:**
- återställningen gav OK: 19 tabeller, 45 radskydd och loggskyddet kom tillbaka;
- en fel nyckel kunde inte låsa upp backupen;
- namn syntes inte i filen.

**Görs:** en gång innan piloten startar, sedan en gång i månaden och efter varje större ändring. Varje test skrivs in här.

| Datum | Var | Resultat |
|---|---|---|
| 2026-12-12 | Lokalt, testdata | OK |
