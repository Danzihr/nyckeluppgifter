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
- **Underbiträden**: UpCloud Oy (server, databas, backup, Stockholm) och Loopia AB (e-post, Sverige).
- **Låssmeden**: se öppen fråga 1.

## Öppna frågor (att ta med till jurist)
1. **Låssmedens roll.** Låssmeden får namn på den som ska hämta och legitimerar personen. Är låssmeden en egen personuppgiftsansvarig (för sitt eget uppdrag och sin fakturering) eller ett biträde åt kunden? Utkasten behandlar låssmeden som **mottagare** tills detta är bedömt.
2. **Kund som är privatperson.** Hur fördelas rollerna när kunden inte är en organisation?
3. **[Leverantörens] egna uppgifter.** Kundkonton, låssmedskonton och säkerhetsloggen kan delvis vara [Leverantörens] egen behandling (för att skydda tjänsten). Det bör stå i en egen förteckning.
4. **UpCloud.** Skriftligt svar kom 2026-12-14 (se leverantorer.md). Kvar att göra: läsa och spara deras biträdesavtal med lista över underbiträden (bilaga 1) ska läsas och sparas. GleSYS valdes bort 2026-12-14 eftersom deras diskar inte krypteras.
5. **Loopia (e-post):** kontrollera var mejlen lagras, hur länge loggar sparas och att de har ett biträdesavtal. Loopia ägs av team.blue (Belgien), som backas av Hg (London, utanför EU men inte USA). Bedöm om det räcker. Scaleway (Paris) finns kvar i koden som reserv.

## Källor
- [IMY: konsekvensbedömning och förteckning enligt art. 35.4](https://www.imy.se/link/61a6f670db5040bba1dcf34bed6fe4c6.aspx)
- [IMY: mall för konsekvensbedömning](https://www.imy.se/globalassets/dokument/mallar/mall-for-konsekvensbedomning-enligt-dataskyddsforordningen.pdf)
- [GDPR artikel 30 på svenska](https://gdpr-text.com/sv/read/article-30)
- [EDPB: yttrande 22/2024 om biträden och underbiträden](https://www.edpb.europa.eu/system/files/2025-05/edpb_opinion_202422_relianceonprocessors-sub-processors_sv_0.pdf)
- [EU-kommissionen: personuppgiftsincidenter](https://commission.europa.eu/law/law-topic/data-protection/rules-business-and-organisations/obligations/what-data-breach-and-what-do-we-have-do-case-data-breach_sv)
- [IMY: anmälan av personuppgiftsincidenter](https://www.imy.se/globalassets/dokument/anmalan-av-personuppgiftsincidenter-enligt-forordning-eu-2016_679.pdf)
- [UpCloud: kryptering av lagring](https://upcloud.com/docs/products/block-storage/features/encryption-at-rest/)
- [UpCloud: säkerhet och integritet](https://upcloud.com/security-privacy/)
- [Scaleway TEM: dataskydd](https://www.scaleway.com/en/docs/transactional-email/reference-content/data-privacy/)

Sidorna lästes via sökresultat 2026-12-12. glesys.com gick inte att öppna direkt härifrån.
