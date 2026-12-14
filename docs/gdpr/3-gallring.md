# Gallring – UTKAST

**UTKAST 2026-12-12. Tiderna är förslag. Kunden bestämmer, eftersom kunden är ansvarig.**

Grundregel: ingenting sparas längre än det behövs. När tiden har gått ut raderas uppgiften eller görs anonym.

| Uppgift | Sparas | Sedan |
|---|---|---|
| Inloggningskod via e-post | 10 minuter, eller tills den har använts | Raderas |
| Inbjudningslänk | 3 dagar, eller tills den har använts | Raderas |
| Misslyckade inloggningsförsök (IP som hash) | 1 dygn | Raderas |
| Inloggning (session) | 1 dygn för administratörer och låssmeder, 90 dagar för boende | Raderas |
| Vem som har en nyckel | Så länge nyckeln är utlämnad | Namnet tas bort 2 år efter att nyckeln har återlämnats eller låset har bytts |
| Kvittens med underskrift | Minst 2 år, och så länge personen har en nyckel som fortfarande fungerar | Raderas |
| Beställning | 2 år efter att den lämnats ut eller nekats | Namnen tas bort, statistiken finns kvar |
| Rapporterad borttappad | Tills låset är bytt eller nyckeln är återfunnen | Namnet tas bort efter 2 år |
| Konto för boende | Tills kunden tar bort personen | Kontot stängs direkt och raderas efter 30 dagar. Kvittenser följer raden ovan |
| Konto för administratör eller låssmed | Tills uppdraget upphör | Stängs direkt, raderas efter 30 dagar |
| Säkerhetslogg | 12 månader | Raderas |
| Kundens hela register när avtalet upphör | 30 dagar (för export) | Raderas |
| Backup | En krypterad backup varje natt, som sparas i 14 dagar. UpCloud tar även egna backuper [tid bekräftas] | Raderade uppgifter försvinner ur backupen inom 14 dagar |
| Loggar hos Scaleway (mottagare, ämne, tid) | Så länge e-postdomänen är aktiv, enligt Scaleway | Vi ber om radering var tredje månad tills Scaleway kan ställa in en kortare tid. Mejlen innehåller så lite som möjligt |

**Bokföring:** fakturor görs inte i appen utan i låssmedens eget affärssystem. Därför gäller bokföringslagens sju år inte uppgifterna i appen. Om appen senare tar fram fakturaunderlag ska den här tabellen ses över.

**I koden:** gallringen körs automatiskt en gång per dygn (`server/sql/003_gallring.sql`) och har egna tester (`server/test/gallring.test.ts`). Varje körning skrivs i säkerhetsloggen med antal, utan namn. Gallringen är det enda som får radera ur säkerhetsloggen, och bara rader som är äldre än 12 månader.

**Inte byggt än:** att avsluta en hel kund (30 dagar för export, sedan radering), och att be Scaleway radera loggar.
