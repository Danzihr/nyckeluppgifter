# Personuppgiftsbiträdesavtal – UTKAST

**UTKAST 2026-12-12. Inte granskat av jurist.**

**Parter**
- **Personuppgiftsansvarig ("Kunden"):** [namn, org.nr]
- **Personuppgiftsbiträde ("Biträdet"):** [Leverantören], [org.nr]

## 1. Vad avtalet gäller
Biträdet behandlar personuppgifter åt Kunden i tjänsten Nyckeluppgifter, ett register över nycklar, cylindrar, låsschema och vem som har vilken nyckel. Vad som behandlas står i bilaga 1.

## 2. Bara enligt Kundens instruktion
Biträdet behandlar uppgifterna bara för att leverera tjänsten och enligt Kundens dokumenterade instruktioner. Hit räknas också hur Kunden ställer in tjänsten. Om Biträdet anser att en instruktion strider mot dataskyddsreglerna säger Biträdet till Kunden direkt.

## 3. Tystnadsplikt
Alla som arbetar hos Biträdet och har åtkomst till uppgifterna har tystnadsplikt.

## 4. Säkerhet
Biträdet har de skyddsåtgärder som står i bilaga 3 och får inte försämra dem utan att Kunden har informerats i förväg.

**Det här sparar tjänsten aldrig:** nyckelkoder, cylinderkoder, delningsuppgifter, bilder av låsscheman, kopior av legitimationer och id-nummer.

## 5. Underbiträden
- Kunden ger ett **allmänt förhandsgodkännande** till de underbiträden som står i bilaga 2.
- Biträdet meddelar Kunden **minst 30 dagar innan** ett underbiträde läggs till eller byts ut. Kunden kan invända. Om parterna inte kommer överens kan Kunden säga upp avtalet utan kostnad.
- Underbiträden får samma skyldigheter som Biträdet har i det här avtalet. Biträdet ansvarar fullt ut för dem.
- Biträdet anlitar bara bolag med säte i Sverige eller EU/EES, som inte ägs av ett bolag utanför EU/EES och som behandlar uppgifterna inom EU/EES.

## 6. Ingen överföring utanför EU/EES
Uppgifterna behandlas och lagras bara inom EU/EES, även backup, loggar och support.

Aviseringar till telefonen går via Apple och Google. De innehåller bara en upplysning om att det finns något nytt, aldrig namn, nycklar eller adresser.

## 7. Hjälp till Kunden
Biträdet hjälper Kunden att
- svara när en person vill ta del av, rätta eller radera sina uppgifter;
- uppfylla kraven på säkerhet, incidentanmälan och konsekvensbedömning (artiklarna 32–36).

## 8. Personuppgiftsincident
Biträdet underrättar Kunden **utan onödigt dröjsmål och senast inom 24 timmar** efter att en incident upptäckts. Biträdet lämnar det underlag som Kunden behöver för att anmäla incidenten till IMY inom 72 timmar. Se incidentrutinen.

## 9. Kontroll
Biträdet visar på begäran att avtalet följs, till exempel med säkerhetsloggen och dokumentation. Kunden får göra en granskning, eller låta någon annan göra den, efter rimligt varsel.

## 10. När avtalet upphör
- Kunden kan exportera sitt register.
- Biträdet raderar Kundens uppgifter **senast 30 dagar** efter att avtalet upphört.
- Kunden får besked när uppgifterna är raderade.
- Raderade uppgifter försvinner ur backupen senast när backupen gallras (se bilaga 3).
- Lagkrav på att spara uppgifter gäller före radering.

## 11. Giltighet
Avtalet gäller så länge Biträdet behandlar personuppgifter åt Kunden.

---

## Bilaga 1 – Behandlingen
- **Ändamål:** hålla register över nycklar och låssystem; hantera beställningar, utlämning mot kvittens och borttappade nycklar; logga in användare; säkerhetslogg.
- **Registrerade:** boende, anställda och andra nyckelinnehavare, personer som hämtar nycklar, styrelseledamöter och administratörer, låssmedens personal.
- **Uppgifter:**
  - namn, e-post, telefon, lägenhet eller enhet och roll i styrelsen;
  - vilka nycklar en person har, beställningar och rapporter om borttappade nycklar;
  - namnet på den som hämtar och kvittens med underskrift (krypterad);
  - vem som kontrollerade legitimationen och när;
  - inloggningsuppgifter: lösenord som hash och tvåfaktorhemlighet (krypterad);
  - säkerhetslogg. IP-adresser sparas bara som hash.
- **Känsliga personuppgifter (art. 9):** inga.
- **Varaktighet:** så länge avtalet gäller, med gallring enligt 3-gallring.md.

## Bilaga 2 – Underbiträden
| Underbiträde | Land, säte | Vad | Var datan finns | Status |
|---|---|---|---|---|
| UpCloud Oy (FO 2431560-5) | Finland (Helsingfors). Privatägt inom EU/EES | Server, databas, backup | Stockholm (se-sto1). Backuper i samma datacenter. Diskar krypterade (AES-256) | Skriftligt svar 2026-12-14: bara EU-anställda har åtkomst, åtkomsten loggas, inga externa underbiträden |
| Loopia AB | Sverige (Stockholm). Ägs av team.blue (Belgien), som backas av investeraren Hg (London) [kontrollera] | Skickar e-post från no-reply@nyckeluppgifter.se (inloggningskoder, inbjudningar, aviseringar, beställningar till kundens egen låssmed) | Sverige [bekräftas skriftligt] | Ej kontrollerat: hur länge Loopia sparar skickade mejl och loggar |

## Bilaga 3 – Skyddsåtgärder
- **Kryptering:**
  - all trafik krypteras med HTTPS;
  - lagrad data krypteras hos underbiträdet [bekräftas];
  - underskrifter och tvåfaktorhemligheter krypteras dessutom i appen.
- **Inloggning:**
  - administratörer, låssmeder och [Leverantören] loggar in med lösenord och engångskod från en app (tvåfaktor);
  - boende loggar in med en kod som skickas till e-posten;
  - inloggningen pausas efter upprepade fel.
- **Behörighet:**
  - servern kontrollerar varje anrop;
  - databasen har en extra spärr per rad, så att man bara ser sin egen kunds uppgifter;
  - låssmeden ser bara godkända beställningar, kundens administratörer och låssystemens nummer;
  - automatiska tester kontrollerar detta.
- **Säkerhetslogg:** inloggningar, misslyckade inloggningar, ändrade behörigheter, exporter, godkännanden och utlämningar loggas. Loggen kan inte ändras i efterhand.
- **Backup:** [plats och intervall bekräftas]. Återställning testas [intervall].
- **Hemliga nycklar:** ligger i miljövariabler och aldrig i källkoden.
