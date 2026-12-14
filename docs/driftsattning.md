# Enkel guide: lägga upp piloten

Bara testdata. Gör en del i taget. Om något strular, skicka en skärmbild till mig. Skicka **aldrig** lösenord eller nycklar.

**Kostnad per månad (exkl. moms):**
- Server hos UpCloud: 6 €, plus en liten summa för daglig backup.
- Loopia: paketet **E-post** (79 kr vid årsbetalning) och **LoopiaDNS** (10 kr). LoopiaDNS behövs för att kunna lägga till adressen pilot.nyckeluppgifter.se.
- Certifikat hos Actalis: gratis.

**Vilken e-post du registrerar konton med:** din privata e-post går bra nu. Kontona står ändå i ditt namn, och du kan byta e-post i dem när du startar ett bolag. Slå på tvåfaktor överallt där det går.

---

## Kan göras nu, på telefonen

### 1. Loopia: e-post åt appen
1. Logga in på Loopia och välj **Uppgradera ditt konto**. Beställ **E-post** och **LoopiaDNS**. Ändra inget annat: domänens inställning ska stå kvar på *Parkerad*.
2. Skapa adressen **no-reply@nyckeluppgifter.se**. Appen skickar sina mejl från den: koder och inbjudningar.
3. Ge den ett långt lösenord: minst 16 tecken, bara bokstäver a–z, siffror och bindestreck, till exempel `Bla-Hast-Sommar-2027-Fyr`. Spara det i din lösenordshanterare.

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
  - `SMTP_PASS`: lösenordet till no-reply-adressen.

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
