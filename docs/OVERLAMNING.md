# Överlämning: Nyckeluppgifter

Läs hela dokumentet innan du ändrar något. Det beskriver läget **2026-12-17** (commit på grenen `claude/pilot`, inte ute på pilotservern än).
Inga lösenord, nycklar eller riktiga personuppgifter står här, och de får aldrig hamna här.

---

## 1. Vem du jobbar åt och hur

- Ägaren är **låssmed sedan ca 10 år, inte programmerare**. Skriver på svenska.
- Vill ha **korta svar på enkel svenska, ett steg i taget**, gärna styrt av skärmbilder som ägaren skickar.
- Arbetssätt som är överenskommet:
  - Ge en plan och vänta på OK innan större arbeten. Bygg i små steg.
  - Skriv automatiska tester, särskilt för behörigheter.
  - **Stanna och fråga** före allt som kostar pengar, inte går att ångra, rör riktiga personuppgifter eller blir publikt.
  - Drift: "du föreslår, jag bestämmer". Visa alltid kostnaden.
  - Visa skärmbilder innan något läggs ut på pilotservern.
  - Ifrågasätt om allt är lätt att förstå både för en ungdom och för en oteknisk 80-åring.
  - Be **aldrig** ägaren klistra in lösenord eller nycklar i chatten. Ägaren skriver in dem själv där de ska stå.
- Ägaren ska kunna visa appen för sin VD och kanske vidare för Procero (äger många låssmedsfirmor). Ta inte ställning i frågan om appen ska säljas via arbetsgivaren eller drivas i eget bolag.

## 2. Vad appen är

Ett nyckelregister för **mekaniska** låssystem. Kunden (BRF, företag, verksamhet) håller koll på nycklar, cylindrar och låsschema och beställer nycklar från sin låssmed. Namnet är **Nyckeluppgifter**, domänen **nyckeluppgifter.se** (Loopia).

Ursprunget var en HTML-demo i en enda fil. Demon var **specifikation för flöden, roller och texter**. Dess lagring och färger kopierades inte. `nyckeluppgifter-kod.zip` i repots rot är en gammal ögonblicksbild av koden (2026-12-12) och behövs inte.

### Roller i piloten
- **Boende** (loggar in med e-postkod) har tre stora knappar: *Beställ nyckel*, *Mina nycklar* och *Jag har tappat en nyckel*.
  - Beställning: den boende **läser av märkningen på nyckeln** med hjälp av en bild som visar var den står. Servern letar bara bland nycklar personen får beställa. Det som skrevs sparas och loggas aldrig.
  - Sedan väljs antal och vem som hämtar: *Jag* eller *Någon annan*. Någon annan kräver för- och efternamn och legitimation vid hämtning.
- **Styrelsen / administratör** (lösenord + tvåfaktor):
  - godkänner eller nekar beställningar, väljer vem som betalar och lämnar ut nycklar mot leg och underskrift (kvittens);
  - hanterar borttappade nycklar och beställer låsbyte;
  - ser registret och söker i det, ser boendelistan och kvittenser, exporterar CSV (loggas) och sätter priset till boende.
- **Låssmed** (lösenord + tvåfaktor):
  - ser **bara godkända** beställningar hos **egna** kunder, markerar *Klar att hämta* och lämnar ut med leg-kontroll på just den namngivna personen och underskrift;
  - ser kundens adminkonton och låssystemens nummer, sätter sina priser och lägger in och ändrar **låsschemat** för egna kunder;
  - ser aldrig vem som har vilken nyckel.
- **Ägaren** (lösenord + tvåfaktor):
  - skapar kunder och låssmedskonton, bjuder in administratörer och lägger in låsscheman;
  - ser säkerhetsloggen, sparar säkerhetsnycklarna och har **demoläget**.
- **Utan låssmed:** beställningen mejlas till kundens egen låssmed. Styrelsen markerar själv *Klar hos låssmeden* och *Registrera som hämtad*, och kunden får lägga in sitt låsschema själv.

### Inte med i piloten
BankID, Hitta låssmed, Swish, betalningar, val av färg och logga per kund eller låssmed, och push-aviseringar (appen mejlar bara "Det finns något nytt").

## 3. Regler som aldrig får brytas (ägarens egna ord, förkortade)

1. **Spara aldrig nyckelkoder, cylinderkoder eller delningsuppgifter**, inte heller i fritext, bilagor, loggar eller backuper.
   - Databasen har `app.no_code()`, som stoppar fem siffror i rad.
   - Servern har samma kontroll i zod.
   - Inklistring i appen hoppar över sådana rader och visar inte innehållet igen.
2. **Spara inga originalbilder av låsscheman.** Bildimport får bara göras om originalet stannar i telefonen och det går att förhandsgranska exakt vilka fält som sparas.
3. **Bara svenska eller europeiska tjänster** för allt som rör kunddata: server, databas, backup, inloggning, e-post, SMS, loggar, felrapportering och statistik.
   - Inga amerikanska bolag, inte heller som underleverantör.
   - Kontrollera bolag och var datan ligger innan du föreslår en tjänst, och visa vad du kontrollerat.
   - GitHub och AI-verktyg får användas för kod, men aldrig med riktig kunddata.
4. **Behörighet kontrolleras på servern vid varje anrop** och dessutom i databasen (radnivåskydd).
   - Låssmeden ser aldrig vem som har vilken nyckel, kvittenser, historik eller boendelistan. Undantaget är om kunden valt att låssmeden sköter boendelistan (`customers.residents_by_locksmith`).
   - En boende ser bara sina egna nycklar och beställningar.
5. **Tvåfaktor (TOTP-app)** för administratörer, låssmeder och ägaren.
6. **Säkerhetslogg** över inloggningar, misslyckade inloggningar, behörigheter, exporter, godkännanden, utlämningar, schemaändringar och demobyten. Logga att leg har kontrollerats och av vem, men **aldrig** en kopia eller ett id-nummer.
7. En tappad nyckel heter **"rapporterad borttappad", aldrig "spärrad"**. Ett test letar efter ordet i appens kod.
8. Aviseringar säger bara att det finns något nytt: inga namn, nycklar eller adresser. App Store och Google Play får ingen data.
9. **Kryptera allt** under överföring och vid lagring. Backup ska finnas på en känd plats och återställningen ska vara testad. Hemligheter ska ligga i miljövariabler, aldrig i git.
10. **Bara testdata** tills ägaren godkänt GDPR-underlaget (`docs/gdpr/`, märkt UTKAST).

**Design:**
- SL-appen är förebild. Mörkt läge först, WCAG AA, och det ska gå att använda för 80-åringar.
- Inga förklarande texter i onödan. Det avancerade ligger bakom **"Se mer"** (`<details class="more">`).
- **Rött betyder bara Neka/Brådskande och grönt bara Godkänn/Klart.**
- Färgen är djup marinblå: bg `#121a26`, kort `#1b2534`, text `#f2f4f7`, dämpad `#a9b4c4`, accent `#f0a070`. Kontrastkollen är gjord för både mörkt och ljust läge.

## 4. Teknik

- **Server:** Node 22 + TypeScript, Fastify 5, `pg`, zod v4, `@node-rs/argon2` och nodemailer. Körs med `tsx`, inget byggsteg.
- **Databas:** PostgreSQL 16 med **RLS** och tre roller:
  - `nu_owner`: äger tabellerna och kör migreringar och seed;
  - `nu_app`: appen, `NOBYPASSRLS`;
  - `nu_auth`: bara inloggning och sessioner.
  - Varje anrop körs i en transaktion med `app.uid` satt (`asUser` i `server/src/db.ts`).
- **Webb:** vanilla TypeScript + Vite, ingen ramverk.
  - Allt finns i `web/src/main.ts`: egen `h`-mall som escapar allt, och vyer som funktioner.
  - `web/src/style.css`.
  - `web/src/schemaparse.ts` tolkar inklistrade låsscheman i telefonen.
  - PWA: `manifest.webmanifest` och `sw.js`.
- **Inloggning:**
  - session i kakan `nu_session` (httpOnly, secure, SameSite=strict);
  - egen TOTP-implementation (`totp.ts`, testad mot RFC 6238);
  - boende loggar in med 6-siffrig e-postkod;
  - administratörer, låssmeder och ägaren loggar in med lösenord + TOTP;
  - inbjudningslänkar gäller i 3 dagar.
- **Skydd:**
  - Alla ändrande anrop kräver rubriken `x-nu: 1` (CSRF).
  - Strikt CSP och HSTS.
  - Underskrifter och TOTP-hemligheter krypteras med AES-256-GCM (`DATA_KEY`).
  - Daglig gallring tar bort gamla personuppgifter (`003_gallring.sql`).
- **Testlösenord framför piloten:** `server/src/gate.ts`, styrs av `PILOT_GATE_PASSWORD`. Manifest och ikoner är öppna, så att appen kan läggas på hemskärmen.

### Viktiga filer
| Fil | Innehåll |
|---|---|
| `server/sql/001_schema.sql` | tabeller, RLS-policyer, rättigheter |
| `server/sql/002_guards.sql` | triggers: vem får ändra beställningar i vilken ordning |
| `server/sql/003_gallring.sql` | gallring |
| `server/sql/004_schema_editors.sql` | **ny:** `app.can_edit_schema()`, som ger ägaren, kundens låssmed och en kund utan låssmed rätt att ändra schemat; `app.key_in_use()`; trigger som håller schemat inom en kund och ett låssystem |
| `server/sql/005_demo.sql` | **ny:** `users.is_demo`, `customers.is_demo`, `app.is_demo_user()` |
| `server/src/routes/*.ts` | `resident`, `admin`, `locksmith`, `owner`, `schema` (ny), `demo` (ny) |
| `server/src/auth.ts` | inloggning, sessioner, inbjudningar |
| `server/src/mail.ts` | e-post: `MAIL_MODE` dev/console/scaleway/smtp |
| `server/scripts/pilot-seed.ts` | testdata för piloten + inbjudningar till ägaren, `+styrelse`, `+lassmed`; boende loggar in med kod till `+boende` |
| `server/test/*.test.ts` | 91 tester (behörighet, demo, inklistring, drift, gallring, testlösenord) |
| `deploy/` | cloud-config (installation), `install.sh`, `migrate.sh` (kör nya sql-filer en gång), `update.sh`, `status.sh`, systemd-enheter |
| `docs/` | leverantörsval, driftsättning, ny-server-guide, backup, tester, GDPR-utkast, skärmbilder |

### API i korthet
Boende:
- `GET /api/c/:cid/orderable` ger bara `{price}`.
- `POST /api/c/:cid/key-lookup {marking}` ger `{found, key}`. Högst 20 försök per kvart.
- `POST /api/c/:cid/orders`, `GET /api/c/:cid/my/keys`, `GET /api/c/:cid/my/orders`, `POST /api/c/:cid/lost`.

Styrelsen:
- `/api/c/:cid/orders|register|search|handout|lost|residents|receipts|prices|export.csv`
- godkänna, neka, klar, hämtad.

Låssmed:
- `/api/ls/orders|customers|prices`
- `/api/ls/orders/:id/ready|handout`

Låsschema (delas av alla som får ändra det):
- `GET /api/c/:cid/schema`
- `POST /api/c/:cid/schema/systems|cylinders|keys`
- `PATCH` och `DELETE` för cylinders och keys
- `POST /api/c/:cid/schema/import`

Ägaren:
- `/api/owner/overview|customers|locksmiths|security-log|keys-to-save`
- demoläget: `GET /api/owner/demo`, `POST /api/owner/demo/switch {user_id}`, `POST /api/demo/back`.

### Demoläget, hur det är byggt
- Finns bara när `DEMO_MODE=1`, eller när `PILOT_GATE_PASSWORD` är satt och `DEMO_MODE` inte är `0`.
- Det fungerar så här:
  1. Ägarens session läggs undan i kakan `nu_owner_back`.
  2. Ett 2-timmarspass skapas för testkontot.
  3. *Tillbaka till ägaren* kräver att den undanlagda kakan är en giltig ägarsession med tvåfaktor.
  4. Ingen ny ägarsession skapas någonsin.
- Bara konton där `app.is_demo_user()` är sant kan visas, det vill säga konton där kontot och alla dess kunder är märkta `is_demo`. Märkningen kan bara sättas direkt i databasen eller av `pilot-seed`.
- Varje byte loggas som `demo_switch`.

## 5. Köra lokalt och testa

```bash
# PostgreSQL 16 på port 5433, superuser postgres/devpass (bara lokalt).
cd server && npm ci && bash scripts/testdb.sh   # skapar nu_test från sql/
npm test                                         # vitest, 91 tester. OBS: testerna nollställer nu_test.
cd ../web && npm ci && npm run build             # bygger web/dist som servern visar
# Starta mot testdatabasen:
export DATABASE_URL_APP=postgres://nu_app:appdev@localhost:5433/nu_test DATABASE_URL_AUTH=postgres://nu_auth:authdev@localhost:5433/nu_test
export DATA_KEY=$(node -e 'console.log(Buffer.alloc(32,7).toString("base64"))') MAIL_MODE=console PUBLIC_URL=http://localhost:3311
OWNER_DATABASE_URL=postgres://nu_owner:ownerdev@localhost:5433/nu_test PILOT_OWNER_EMAIL=agare@exempel.se npx tsx scripts/pilot-seed.ts
PORT=3311 PILOT_GATE_PASSWORD=<valfritt lokalt> npx tsx src/main.ts   # mejlen (koder, inbjudningar) skrivs i terminalen
```
Lösenorden ovan finns bara i den lokala testdatabasen. Webbläsartester gjordes med Playwright mot `localhost:3311`. Skripten låg i en tillfällig mapp och finns inte i repot.

## 6. Drift: pilotservern

- **Adress:** https://pilot.nyckeluppgifter.se, skyddad med ett testlösenord. Bara testdata.
- **Server:** UpCloud Stockholm (SE-STO1), plan Starter, krypterad disk och veckobackup, cirka 7 €/mån. Servern skapades från `deploy/cloud-config.yaml` (se `docs/guide-ny-server.md`).
- **DNS:** Loopia. Posten `pilot` pekar på serverns IP. Även `@` och `www` pekar dit av misstag, vilket är ofarligt.
- **E-post:** Scaleway Transactional Email (Paris) från `no-reply@post.nyckeluppgifter.se`.
- **HTTPS:** Caddy med certifikat från Actalis (gratis ACME, EAB-paret som gäller 90 dagar, `key_type rsa2048`).
- **Automatik på servern:**
  - `nu-update.timer` hämtar `origin/main` var 5:e minut, kör `migrate.sh`, bygger och startar om, och backar vid fel.
  - **Allt som pushas till `main` hamnar alltså på piloten inom cirka 5 minuter.** Pusha inte till `main` utan ägarens OK.
  - `nu-backup.timer` tar en krypterad backup kl 03:15 varje natt (pg_dump + age) och gör ett återställningstest.
  - Statussidan `/var/www/setup/steg.txt` visar HTTPS och e-post.
- Hemligheterna ligger i `/etc/nyckeluppgifter/app.env` och `owner.env` på servern, aldrig i git.
- **Grenar:**
  - `main` är det som körs på piloten.
  - `claude/pilot` innehåller också det senaste arbetet: commit `393793f` med marinblått, läs av nyckeln, låsschema och demoläge. **Det är inte ute än, ägaren har inte sagt OK.**
  - För att lägga ut: slå ihop `claude/pilot` till `main` och pusha. `migrate.sh` kör då `004` och `005` automatiskt. Det är provat mot en kopia byggd som pilotens databas.

## 7. Status

**Klart och testat:**
- alla flöden för fyra roller och läget utan låssmed;
- tvåfaktor, säkerhetslogg, gallring, backup och återställningstest;
- testlösenordet och inbjudningar;
- nytt utseende, läs av nyckeln, låsschema-redigering med inklistring och demoläge.

**Testat på ägarens telefon:** inbjudan, inloggning som ägare med tvåfaktor, kundlistan.

**Inte testat ännu:**
- hemskärmsinstallation på riktig telefon;
- de andra rollerna på telefonen;
- förnyelse av Actalis-certifikatet;
- de nya funktionerna på piloten.

## 8. Kvar att göra (i ordning)

1. **Ägarens OK** för att lägga ut `claude/pilot` på piloten, och två beslut ägaren kan ändra:
   - Låssmeden ser nu nycklarnas namn och vilka dörrar de passar i hos egna kunder, så att schemat kan läggas in. Låssmeden ser fortfarande aldrig vem som har vilken nyckel.
   - En kund utan ansluten låssmed får lägga in sitt schema själv.
2. **Läsa in låsschema från foto eller PDF i telefonen**, aldrig på servern:
   - Använd självhostade pdf.js och Tesseract.js, inget CDN.
   - Texten går in i samma förhandsvisning som inklistringen (`schemaparse.ts`). Inget original laddas upp.
   - Ägaren vill kunna fota en skärm eller ett papper, eller skicka en PDF eller inskannade papper.
3. Fortsatt finslipning, skärm för skärm, med skärmbilder till ägaren.
4. **Slutrapport:** vad som testats och hur, och vad som inte testats.
5. **Presentationsvideo** (sist, när ägaren säger till). Tre videor är planerade: till arbetsgivaren, till BRF:er och till företag.

**Innan riktiga data (kräver ägarens beslut):**
- Byt alla hemligheter som står kvar i serverns user data hos UpCloud: Scaleway-nyckeln, Actalis-paret och testlösenordet.
- Automatisk påfyllning hos UpCloud. IP-villkor på Scaleway-nyckeln.
- Scaleways biträdesavtal. Ägaren ska godkänna GDPR-utkasten.
- Återställningstest varje månad.
- Actalis efter gratisåret (till december 2027). Scaleway-nyckeln går ut i november 2027.
- Ägaren ska ha sparat säkerhetsnycklarna under *Mer → Säkerhetsnycklar att spara*. Kontrollera att det är gjort.

## 9. Fällor som redan kostat tid

- `update.sh` måste köra git som användaren `nu` (annars blir det "dubious ownership").
- sudo nollställer PATH, så node måste anges som `/opt/node/bin`.
- Formuläret för testlösenordet (`POST /__gate`) är undantaget från CSRF-rubriken bara när anropet kommer från samma webbplats.
- `/gate.js` behåller `#`-delen, så att inbjudningslänkar överlever testlösenordet.
- Vyer som ritas utan adressbyte ska ha `back: () => ...` i `show()`. Annars går *Tillbaka* fel.
- Vissa vyer ersätter `handlers` helt efter `show()`. Lägg därför globala knappar (som demolägets) i klicklyssnaren.
- Telefoner minns gammal DNS (TTL 3600). Safari kan visa en gammal sida i cache.
- Vitest nollställer testdatabasen. En lokal server som körs samtidigt måste då startas om och få ny testdata.
