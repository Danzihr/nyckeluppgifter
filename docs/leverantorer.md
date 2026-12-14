# Leverantörsjämförelse (utkast, 2026-12-12)

Alla priser är exkl. moms och hämtade via webbsökning. Leverantörernas egna sidor gick inte att öppna direkt härifrån. **Priserna ska bekräftas skriftligt** med mejlet längre ner.

## Kontrollerat per bolag

| | Elastx | GleSYS | UpCloud |
|---|---|---|---|
| Bolag | Elastx AB, Stockholm | GleSYS AB, Falkenberg | UpCloud Oy, Helsingfors |
| Ägare | Uppgift: investeraren Sobro. **Ej bekräftat.** | Cube Infrastructure Managers (fond i Luxemburg) sedan 2023 | Ej hittat. Underbiträden är enligt UpCloud bara egna helägda dotterbolag |
| Datacenter | Sverige | Egna i Stockholm, Falkenberg och Finland | Stockholm finns (se-sto1) |
| Hanterad PostgreSQL | Ja. Kryptering, 24/7-support ingår | Ja (PostgreSQL 18). Backup ingår. Ingen automatisk failover | Ja, i Stockholm |
| Minsta databas | **2 025 kr/mån** (2 vCPU, 4 GB). Höjning med 10 % har aviserats | Pris ej hittat | 30 €/mån (1 nod), 100 €/mån (2 noder) |
| Minsta server | Ej hittat | Ca 140 kr/mån (1 vCPU, 1 GB) | 3 €/mån (1 GB) |
| Amerikanskt i kedjan? | Inget hittat | Inget hittat | Inget hittat |

## Förslag (ändrat 2026-12-14)
- **GleSYS valdes bort.** Deras support svarade skriftligt 2026-12-14 att diskarna inte krypteras. Det strider mot kravet på kryptering av lagrad data. Supportens åtkomst kunde de inte heller svara på.
- **UpCloud i Stockholm för både piloten och riktiga data:**
  - kryptering av diskarna (AES-256) utan extra kostnad, vald när servern skapas;
  - underbiträden är enligt UpCloud bara egna helägda bolag;
  - ungefär 5–15 € i månaden för en liten server.
  - **Skriftligt svar från UpCloud support 2026-12-14:**
    - Krypteringen av lagrad data är fullt lanserad (inte beta) i Stockholm. Den använder AES-256 med nycklar som UpCloud sköter. Backuper, ögonblicksbilder och kopior av en krypterad disk krypteras också.
    - Backuper av en server i Stockholm ligger i samma datacenter, alltså i Stockholm. (Om vi senare använder UpCloud hanterade databas ligger dess backuper i Helsingfors.)
    - Datacentren i EU drivs helt från Europa. Bara anställda som finns i EU får full fjärråtkomst. Åtkomsten loggas så att loggen inte kan ändras (ISO 27001, CISPE).
    - För servrar i EU används inga externa underbiträden.
    - Bolaget är UpCloud Oy (FO-nummer 2431560-5), privatägt och registrerat i Helsingfors. Det ägs varken direkt eller indirekt av något bolag utanför EU/EES.
    - Pris: planen Starter 1xCPU-2GB kostar 6 € i månaden exkl. moms. Den har 1 processor, 2 GB minne och 20 GB lagring, och krypteringen ingår gratis.
- **Det du underhåller själv:** ingenting dagligen. Servern uppdaterar sig själv, tar backup och gallrar. Det du gör är att vara med på återställningstestet en gång i månaden. Larm via mejl när något går fel finns inte än.

## E-post och SMS
- **E-post (beslut 2026-12-14): Scaleway Transactional Email**, med Loopia som reserv. Skäl:
  - **Kostnad:** 300 mejl i månaden ingår och sedan kostar det 0,25 € per 1 000 mejl. Loopias e-post kostar 79 kr i månaden.
  - **Kapacitet:** byggt för appar, med 10 000 mejl i månaden som standard och möjlighet att höja. Loopia har en gräns på 200 mejl i timmen.
  - **Dokumentation:** var datan ligger och vilka underbiträden som används finns dokumenterat. För Loopia är det okänt.
  - Appen skickar från underdomänen post.nyckeluppgifter.se, så att huvuddomänen är fri för en vanlig e-postlåda senare.
  - **Kvar att bevaka:** Scaleway sparar loggar (mottagare, ämne, tid) så länge domänen är aktiv. Radering sker på begäran och kortare tider är utlovade 2027. Mejlen innehåller så lite som möjligt.
  - **Loopia som reserv:** stöds via SMTP (`MAIL_MODE=smtp`), testat mot en lokal testserver.
- **Reserv: Scaleway Transactional Email.** Franskt bolag (Iliadkoncernen). Enligt Scaleway lagras allt i Paris, och inget kopieras utanför EU. Inga underbiträden för mejlens innehåll. Ca 0,25 € per 1 000 mejl. Piloten kostar i praktiken nästan ingenting.
- **SMS:** behövs inte i piloten. Senare: 46elks (svensk teleoperatör).

## UpCloud DPA, läst 2026-12-14
DPA:n ingår i Terms of Service (bilaga 3) och gäller automatiskt. Ägaren har sparat den som PDF.
- **Underbiträden i Stockholm (SE-STO1): inga.** Datacentren inom EU/EES drivs direkt av UpCloud Oy.
- Datan flyttas inte från det valda datacentret utan kundens uppdrag.
- Personuppgiftsincident: UpCloud meddelar kunden utan onödigt dröjsmål.
- När kontot avslutas raderas datan.
- Byte av underbiträde meddelas 30 dagar i förväg, och kunden kan säga nej.
- **Värt att veta:** UpCloud har helägda dotterbolag utanför EU, bland annat UpCloud USA Inc. De används bara om man väljer datacenter i de länderna. Vi använder bara SE-STO1, och Edge/CDN (Bunny, Slovenien) används inte.

## Att hålla koll på (läggs till 2026-12-14)
- **Actalis gratisplan gäller ett år** (till december 2027). Certifikaten är 90 dagar och förnyas automatiskt via ACME. Innan appen går skarpt: välj Bronze (cirka 12,50 € i månaden) eller ett annat europeiskt alternativ.
- **Scaleway API-nyckeln slutar gälla december 2027.** Förnya den i november 2027. Nyckeln har bara rätten TransactionalEmailEmailApiCreate i projektet Nyckeluppgifter.
- **Scaleway TEM-priset höjs 1 januari 2027:** 0,40 € per 1 000 mejl över de 300 gratis i månaden.
- När servern finns: begränsa Scaleway-nyckeln till serverns IP-adress (IAM-villkor).

## Mejl till leverantören (skicka från ditt eget mejl)

> Ämne: Frågor inför val av leverantör – nyckelregister med personuppgifter
>
> Hej,
>
> Jag planerar en webbtjänst för nyckelregister åt bostadsrättsföreningar och företag. Registret innehåller personuppgifter (namn, kontaktuppgifter, vem som har vilken nyckel) och kan därför vara känsligt. Vi tänker använda er [hanterade PostgreSQL / server] i [datacenter].
>
> Jag vill ha skriftligt svar för just den tjänsten:
> 1. I vilket land och vilket datacenter ligger datan, backuperna och loggarna?
> 2. Kopieras något utanför EU/EES, även tillfälligt?
> 3. Varifrån kan er support och er drift komma åt datan, och hur loggas den åtkomsten?
> 4. Vilka underleverantörer (underbiträden) används, och var hör de hemma?
> 5. Ägs ert bolag direkt eller indirekt av ett bolag utanför EU/EES, och kan ni bli tvingade att lämna ut data till en myndighet utanför EU/EES?
> 6. Krypteras datan och backuperna när de lagras? Vem har nycklarna?
> 7. Hur ofta tas backup, hur länge sparas den, och hur återställer vi den?
> 8. Har ni ett personuppgiftsbiträdesavtal vi kan skriva under?
> 9. Vad kostar den minsta nivån per månad, och är någon prisändring planerad?
>
> Tack på förhand!
> [Namn, telefon]
