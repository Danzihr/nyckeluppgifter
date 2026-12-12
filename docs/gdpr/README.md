# GDPR-underlag – UTKAST

**UTKAST 2026-12-12. Inte granskat av jurist. Får inte användas för riktiga personuppgifter förrän ägaren har godkänt det.**

Ordet **[Leverantören]** står för den som driver Nyckeluppgifter. Det är inte bestämt om det blir ett eget bolag eller ägarens arbetsgivare. Det beslutet påverkar inte innehållet, bara vem som skriver under.

| Dokument | Vad det är |
|---|---|
| [1-bitradesavtal.md](1-bitradesavtal.md) | Avtal mellan kunden och [Leverantören], med underbiträden |
| [2-registerforteckning.md](2-registerforteckning.md) | Förteckning enligt artikel 30 |
| [3-gallring.md](3-gallring.md) | Hur länge uppgifterna sparas |
| [4-incidentrutin.md](4-incidentrutin.md) | Vad vi gör om något läcker |
| [5-konsekvensbedomning.md](5-konsekvensbedomning.md) | Bedömning av risker (DPIA) |

## Roller i korthet
- **Kunden** (förening, företag, verksamhet) är **personuppgiftsansvarig** för sitt register.
- **[Leverantören]** är **personuppgiftsbiträde**: driver appen åt kunden enligt kundens instruktion.
- **Underbiträden**: GleSYS AB (server, databas, backup, Sverige) och Scaleway SAS (e-post, Frankrike).
- **Låssmeden**: se öppen fråga 1.

## Öppna frågor (att ta med till jurist)
1. **Låssmedens roll.** Låssmeden får namn på den som ska hämta och legitimerar personen. Är låssmeden en egen personuppgiftsansvarig (för sitt eget uppdrag och sin fakturering) eller ett biträde åt kunden? Utkasten behandlar låssmeden som **mottagare** tills detta är bedömt.
2. **Kund som är privatperson.** Hur fördelas rollerna när kunden inte är en organisation?
3. **[Leverantörens] egna uppgifter.** Kundkonton, låssmedskonton och säkerhetsloggen kan delvis vara [Leverantörens] egen behandling (för att skydda tjänsten). Det bör stå i en egen förteckning.
4. **GleSYS.** Skriftligt svar om kryptering, backupens plats och supportens åtkomst saknas. Deras egen lista över underbiträden ska läsas och sparas.
5. **Scaleway sparar loggar** (mottagare, ämnesrad, tid) så länge domänen är aktiv. Se 3-gallring.md.

## Källor
- [IMY: konsekvensbedömning och förteckning enligt art. 35.4](https://www.imy.se/link/61a6f670db5040bba1dcf34bed6fe4c6.aspx)
- [IMY: mall för konsekvensbedömning](https://www.imy.se/globalassets/dokument/mallar/mall-for-konsekvensbedomning-enligt-dataskyddsforordningen.pdf)
- [GDPR artikel 30 på svenska](https://gdpr-text.com/sv/read/article-30)
- [EDPB: yttrande 22/2024 om biträden och underbiträden](https://www.edpb.europa.eu/system/files/2025-05/edpb_opinion_202422_relianceonprocessors-sub-processors_sv_0.pdf)
- [EU-kommissionen: personuppgiftsincidenter](https://commission.europa.eu/law/law-topic/data-protection/rules-business-and-organisations/obligations/what-data-breach-and-what-do-we-have-do-case-data-breach_sv)
- [IMY: anmälan av personuppgiftsincidenter](https://www.imy.se/globalassets/dokument/anmalan-av-personuppgiftsincidenter-enligt-forordning-eu-2016_679.pdf)
- [GleSYS personuppgiftsbiträdesavtal](https://glesys.com/terms-policies/data-processing-agreement) och [underbiträden](https://glesys.com/terms-policies/data-processing-agreement/appendix-b)
- [GleSYS PostgreSQL tjänstebeskrivning](https://docs.glesys.com/products/database/details/postgresql/service-description)
- [Scaleway TEM: dataskydd](https://www.scaleway.com/en/docs/transactional-email/reference-content/data-privacy/)

Sidorna lästes via sökresultat 2026-12-12. glesys.com gick inte att öppna direkt härifrån.
