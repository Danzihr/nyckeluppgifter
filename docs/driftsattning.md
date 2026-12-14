# Lägga upp piloten på pilot.nyckeluppgifter.se

Bara testdata. Det tar ungefär en timme. Du skriver inga kommandon. Lösenord och nycklar skriver du bara på de ställen som står här, aldrig i chatten.

**Kostnad:**
- Server hos UpCloud i Stockholm: 6 € i månaden exkl. moms (planen Starter 1xCPU-2GB). Daglig extra backup hos UpCloud kostar lite till; priset visas när du väljer den.
- E-post hos Scaleway: i praktiken nästan gratis.
- Certifikat hos Actalis: gratis.
- Domänen har du redan.

## 1. E-post: Scaleway (Paris)
1. Skapa ett konto på scaleway.com.
2. Välj **Transactional Email**, sedan **Add domain**. Skriv `nyckeluppgifter.se` och välj regionen **Paris**.
3. Scaleway visar några DNS-poster (SPF, DKIM och kanske MX eller DMARC). Logga in på Loopia, gå till **DNS-editor** för nyckeluppgifter.se och lägg in varje post precis som Scaleway visar den. Vänta tills Scaleway visar att domänen är godkänd. Det kan ta några timmar.
4. Skapa en **API-nyckel** under **IAM** med behörighet för Transactional Email. Skriv upp **Project ID** och **Secret Key**. Visa dem inte för någon.

## 2. Certifikat för HTTPS: Actalis (Italien)
1. Skapa ett gratis konto för ACME-certifikat hos Actalis.
2. Där får du två värden: **KID** och **HMAC-nyckel**. Skriv upp dem.

(Varför inte Let's Encrypt? Det är vanligast, men det drivs av en amerikansk organisation. Actalis är europeiskt.)

## 3. Server: UpCloud (Stockholm)
1. Skapa ett konto på upcloud.com och slå på tvåfaktor.
2. Välj **Deploy server** och gör de här valen:
   - **Location:** Stockholm (se-sto1).
   - **Plan:** Starter 1xCPU-2GB.
   - **Operating system:** Ubuntu Server 24.04 (cloud-init).
   - **Storage:** slå på **Encryption at rest**. Viktigt: det går inte att slå på efteråt.
   - **Login method:** välj ett lösenord och spara det i din lösenordshanterare.
   - **Metadata service:** ska vara på.
   - **Backup:** välj daglig backup (*Simple Backup*). Då finns en extra krypterad kopia av hela servern i Stockholm, utöver serverns egen backup.
3. Öppna fältet **Initialization script / User data** och klistra in hela filen `deploy/cloud-config.yaml` från GitHub (knappen *Raw*, markera allt och kopiera).
4. Ändra raderna under **DINA UPPGIFTER**:
   - `OWNER_EMAIL`: din e-post, utan +.
   - `GATE_PASSWORD`: ett testlösenord som du hittar på. Minst 10 tecken, bara bokstäver a–z, siffror och bindestreck, till exempel `Gron-Bil-42-sommar`. Det är lösenordet för att öppna testadressen.
   - `ACTALIS_KID` och `ACTALIS_HMAC`: värdena från steg 2.
   - `SCW_PROJECT_ID` och `SCW_SECRET_KEY`: värdena från steg 1.
5. Skapa servern och skriv upp dess **IP-adress** (IPv4).

## 4. Adressen: Loopia
1. Öppna DNS-editorn för nyckeluppgifter.se och lägg till underdomänen **pilot**.
2. Ge den en **A-post** med serverns IPv4-adress.

## 5. Ge servern tillgång till koden: GitHub
1. Öppna `http://IP-ADRESSEN` i webbläsaren (vanlig http). Där visas en nyckel.
2. Gå till GitHub, öppna repot **nyckeluppgifter** och välj **Settings → Deploy keys → Add deploy key**.
3. Skriv titeln *Pilotservern* och klistra in nyckeln. Kryssa **inte** i *Allow write access*. Spara.
4. Sidan på servern visar nu hur det går. Efter ungefär 10 minuter står det **KLAR**.

## 6. Första inloggningen
1. Du får tre mejl med inbjudningar:
   - till din egen adress (ägare);
   - till `din+styrelse@…` (styrelsen);
   - till `din+lassmed@…` (låssmeden).
2. Öppna **https://pilot.nyckeluppgifter.se**, skriv testlösenordet och använd sedan din inbjudan. Välj ett lösenord och ställ in tvåfaktor med en app för engångskoder.
3. Gå till **Mer → Säkerhetsnycklar att spara**. Spara båda nycklarna i din lösenordshanterare och tryck på **Jag har sparat dem**.
4. Boende-kontot loggar in med en kod som skickas till `din+boende@…`.

## 7. Installera appen på telefonen
- **iPhone:** öppna adressen i Safari och välj **Dela → Lägg till på hemskärmen**.
- **Android:** öppna adressen i Chrome och välj **⋮ → Installera app**.

## Det här sköter servern själv
- Säkerhetsuppdateringar varje natt, och omstart klockan 04:30 när det behövs.
- Backup klockan 03:15. Den är krypterad och sparas i 14 dagar.
- Gallring av gamla uppgifter varje dygn.
- Ny version från GitHub (grenen main) installeras inom 5 minuter. Om den inte fungerar går servern tillbaka till den förra versionen.
- Ingen kan logga in på servern via nätet (SSH är stängt). I en nödsituation använder du konsolen hos UpCloud.

## Om något går fel
- Sidan på `http://IP-ADRESSEN` visar vad servern har gjort och om något har gått fel.
- Ta en skärmbild och skicka den till mig. Skicka aldrig lösenord eller nycklar.
