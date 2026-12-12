# Konsekvensbedömning (DPIA) – UTKAST

**UTKAST 2026-12-12. Utgår från att en konsekvensbedömning krävs.** Kunden är ansvarig för bedömningen. [Leverantören] tar fram underlaget och hjälper till (artikel 28.3 f). Bedömningen ska göras om när tjänsten ändras, till exempel med bildimport, BankID eller Swish.

## 1. Behöver en konsekvensbedömning göras?
IMY:s huvudregel: en konsekvensbedömning krävs om minst två av kriterierna i myndighetens förteckning uppfylls.

| Kriterium | Uppfyllt? | Varför |
|---|---|---|
| Uppgifter av mycket personlig karaktär | **Ja** | Vem som kan öppna vilken dörr och var personen bor. En läcka kan leda till inbrott |
| Sårbara registrerade | **Ja** | Många användare är äldre |
| Stor omfattning | Inte i piloten, troligen senare | Många kunder i samma tjänst |
| Systematisk övervakning | Nej | Inloggningar loggas bara av säkerhetsskäl |
| Automatiska beslut, profilering, ny teknik | Nej | Beslut fattas av styrelsen |

Två kriterier är uppfyllda, så **en konsekvensbedömning görs.**

## 2. Beskrivning
Kunden registrerar nycklar, cylindrar och låsschema för hand. Den som beställer en nyckel väljer om hen själv eller någon annan hämtar den. Styrelsen godkänner beställningen. Låssmeden ser den godkända beställningen och lämnar ut nyckeln till den person som står i den, efter att ha kontrollerat legitimationen och fått en underskrift. Uppgifterna finns i bilaga 1 till biträdesavtalet.

## 3. Nödvändighet och proportionalitet
- **Ändamålet** är att veta vem som har vilken nyckel, vilket fastighetsskydd kräver.
- **Bara det som behövs sparas:**
  - inga koder;
  - inga bilder;
  - inga personnummer;
  - ingen kopia av legitimationen, bara att den har kontrollerats och av vem.
- **Låssmeden ser minimalt:** godkända beställningar, kundens administratörer och låssystemens nummer.
- **Boende ser bara sitt eget.**
- **Uppgifterna gallras** enligt gallringsreglerna.
- **De registrerade får information** genom kundens integritetstext [ska skrivas].

## 4. Risker och åtgärder
| Risk | Följd | Åtgärd | Kvarstående risk |
|---|---|---|---|
| Registret läcker | Inbrott, otrygghet | Inga koder lagras; behörighet kontrolleras på servern och i databasen; kryptering; drift i Sverige; tester | Låg |
| Konto för administratör eller låssmed kapas | Någon ser eller ändrar uppgifter | Tvåfaktor; korta sessioner; logg; låssmeden ser lite | Låg |
| Fel person hämtar en nyckel | Obehörig får en nyckel | Hämtarens namn är låst; legitimation och underskrift krävs; utlämningen loggas | Låg |
| Falsk trygghet om borttappade nycklar | Man tror att nyckeln slutat fungera | Texten säger alltid "rapporterad borttappad", aldrig "spärrad" | Låg |
| Leverantörens personal eller support ser uppgifter | Intrång i privatlivet | Ägarkontot ser inte vem som har vilken nyckel; GleSYS supportåtkomst [väntar på svar] | Medel tills svaret har kommit |
| Uppgifter lämnar EU | Utländsk myndighet kan få åtkomst | Bara EU-tjänster; aviseringar utan innehåll; appbutikerna får ingen data | Låg |
| Uppgifter sparas för länge | Onödig risk vid läcka | Gallring. **Är inte byggd ännu** | Hög tills den är byggd |
| En äldre användare gör fel | Fel nyckel beställs, eller en uppgift lämnas ut fel | Enkel app; styrelsen godkänner allt | Låg |
| Någon kommer åt en boendes e-post | Kan se den boendes nycklar och beställa | Beställningen kräver styrelsens godkännande; hämtaren måste legitimera sig | Låg |
| Mejl till kundens egen låssmed (utan ansluten låssmed) | Namn och nyckel ligger i låssmedens inkorg | Bara det nödvändiga skickas; krypterat på vägen [kontrolleras] | Medel |

## 5. Slutsats (utkast)
Efter åtgärderna bedöms risken som acceptabel, under förutsättning att
1. gallringen har byggts;
2. GleSYS svar har godkänts;
3. backup och återställning har testats;

innan riktiga uppgifter läggs in. Om en hög risk kvarstår måste kunden samråda med IMY (artikel 36).

**Beslut:** [Kunden, datum, namn]
