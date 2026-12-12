# Vad som är testat (2026-12-12)

## Automatiska tester: 49 st, alla godkända
Körs med `cd server && npm test` mot en riktig PostgreSQL med påhittad data.
Varje behörighetstest provar **både** servern och databasen direkt (radnivåskydd).

- Inloggning: lösenord utan engångskod kommer inte in. Fel kod nekas och loggas. Administratörer kan inte använda e-postkod.
  För många försök pausar inloggningen. En boende som blir administratör måste logga in med tvåfaktor.
- Boende: ser bara egna nycklar och beställningar, kan inte se register, söka, exportera, beställa grannens nyckel eller rapportera någon annans nyckel.
- Låssmed: ser bara godkända beställningar hos egna kunder. Ser aldrig vem som har vilken nyckel, kvittenser, nycklar, borttappade nycklar,
  boende (utom när kunden valt det) eller kundens eget pris. En annan låssmed ser ingenting.
- Utlämning: bara personen i beställningen får hämta, leg och underskrift krävs, leg-kontrollen loggas utan id-nummer.
- Styrelsen: ser bara sin egen förening. Export loggas. Pris till boende fungerar.
- Utan låssmed: beställningen mejlas till kundens egen låssmed.
- Ägaren: ser inte vem som har vilken nyckel eller kvittenser. Koder (5+ siffror i följd) stoppas i låsschemat.
- Säkerhetsloggen kan inte ändras eller raderas. Appens databasanslutning kommer inte åt lösenord eller tvåfaktornycklar.
- Ordet "spärrad" finns inte i appen. Databasen har inga kolumner för koder eller bilder.

## Kontrast (WCAG AA)
Alla färgpar i ljust och mörkt läge klarar kravet (lägst 6,2:1 för text).

## Prövat för hand i webbläsare (skärmbilder i docs/skarmbilder)
Alla tre rollerna och ägaren, hela flödet beställ → godkänn → klar → utlämning, i mörkt och ljust läge, på en iPhone-stor skärm.

## Inte testat än
- På en riktig telefon, installation på hemskärmen och aviseringar.
- Riktig e-post (Scaleway). Testerna använder en låtsasbrevlåda.
- Backup och återställning (görs när servern finns).
- Skärmläsare (VoiceOver/TalkBack) och mycket stor text.
- Drift på internet, lösenordsskyddet för testadressen och HTTPS.
