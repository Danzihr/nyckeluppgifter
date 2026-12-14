# Enkel guide: lägga upp piloten

Bara testdata. Gör en del i taget. Om något strular, skicka en skärmbild till mig. Skicka **aldrig** lösenord eller nycklar.

**Kostnad per månad (exkl. moms):**
- Server hos UpCloud: 6 €, plus en liten summa för daglig backup.
- E-post hos Scaleway (Paris): 0 kr. 300 mejl i månaden ingår, och därefter kostar det 0,25 € per 1 000 mejl.
- LoopiaDNS: 10 kr. Behövs för att lägga in adresserna. Loopias e-postpaket behövs **inte**.
- Certifikat hos Actalis: gratis.

**Vilken e-post du registrerar konton med:** din privata e-post går bra nu. Kontona står ändå i ditt namn, och du kan byta e-post i dem när du startar ett bolag. Slå på tvåfaktor överallt där det går.

---

## Kan göras nu, på telefonen

### 1. Loopia och Scaleway: e-post åt appen
Appen skickar från **no-reply@post.nyckeluppgifter.se**. Den egna underdomänen *post* gör att nyckeluppgifter.se är ledig för en vanlig e-postlåda senare, till exempel när du startar ett bolag.
1. **Loopia:** välj **Uppgradera ditt konto** och beställ bara **LoopiaDNS**. Ändra inget annat: domänen ska stå kvar på *Parkerad*.
2. **Scaleway:** skapa ett konto på scaleway.com med din privata e-post. Välj kontotypen *Personal project*. Slå på tvåfaktor och lägg in ett betalkort.
3. Välj **Transactional Email**, sedan **Add domain**. Skriv `post.nyckeluppgifter.se`, välj **Paris** och planen **Essential**.
4. Scaleway visar fyra DNS-poster: SPF, DKIM, MX och DMARC. Lägg in dem i Loopias **DNS-editor** precis som de står. Det kan vi göra tillsammans. Vänta sedan tills Scaleway visar att domänen är godkänd.
5. Under **IAM** skapar du en **API-nyckel** med behörighet för Transactional Email. Skriv upp **Project ID** och **Secret Key** i din lösenordshanterare. Visa dem inte för någon.

### 2. Actalis: gratis certifikat för HTTPS
1. Skapa ett gratis konto för **ACME** hos Actalis med din privata e-post.
2. I kontot finns två värden: **KID** och **HMAC**. Låt dem stå kvar där. Du klistrar in dem i steg 4.

### 3. UpCloud: konto
1. Skapa ett konto på upcloud.com med din privata e-post.
2. Slå på tvåfaktor och lägg in ett betalkort.
3. Vänta med att skapa servern. Det gör vi tillsammans.

---

## Hemma, vid datorn (vi tar det tillsammans)

### 4. UpCloud: skapa servern
Välj **Deploy server**:
- **Location:** Stockholm.
- **Plan:** Starter 1xCPU-2GB.
- **System:** Ubuntu Server 24.04 (cloud-init).
- **Encryption at rest:** PÅ. Det går inte att ändra efteråt.
- **Backup:** daglig (*Simple Backup*).
- **Login:** ett lösenord som du sparar i din lösenordshanterare.
- **User data:** klistra in filen `deploy/cloud-config.yaml` och fyll i raderna under **DINA UPPGIFTER**:
  - `OWNER_EMAIL`: din privata e-post.
  - `GATE_PASSWORD`: ett testlösenord som du hittar på, med minst 10 tecken (a–z, siffror, bindestreck).
  - `ACTALIS_KID` och `ACTALIS_HMAC`: från Actalis.
  - `SCW_PROJECT_ID` och `SCW_SECRET_KEY`: från Scaleway.

Skriv upp serverns **IP-adress**.

### 5. Loopia: adressen
Lägg till underdomänen **pilot** under nyckeluppgifter.se med en **A-post** till serverns IP-adress.

### 6. GitHub: ge servern läsrätt till koden
1. Öppna `http://IP-ADRESSEN` i webbläsaren. Där visas en nyckel.
2. Gå till GitHub, öppna repot nyckeluppgifter och välj **Settings → Deploy keys → Add deploy key**. Klistra in nyckeln. Kryssa **inte** i *Allow write access*.
3. Vänta ungefär 10 minuter, tills sidan visar **KLAR**.

### 7. Logga in och installera
1. Du får mejl med inbjudningar:
   - till din e-post (ägare);
   - till din+styrelse@ (styrelsen);
   - till din+lassmed@ (låssmeden).
   Boende-kontot loggar in med en kod som skickas till din+boende@.
2. Öppna **https://pilot.nyckeluppgifter.se**, skriv testlösenordet och använd sedan inbjudan. Där väljer du lösenord och ställer in tvåfaktor.
3. Gå till **Mer → Säkerhetsnycklar att spara**. Spara nycklarna i din lösenordshanterare och tryck på **Jag har sparat dem**.
4. Installera appen på telefonen:
   - **iPhone:** öppna adressen i Safari och välj **Dela → Lägg till på hemskärmen**.
   - **Android:** öppna adressen i Chrome och välj **⋮ → Installera app**.

---

## Det här sköter servern själv
- Säkerhetsuppdateringar.
- Backup varje natt, krypterad.
- Gallring av gamla uppgifter.
- Nya versioner från GitHub. Om en ny version inte fungerar går servern tillbaka till den förra.
