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
| Kvittens med underskrift | Så länge nyckeln är utlämnad | Raderas 2 år efter återlämning eller låsbyte |
| Beställning | 2 år efter att den lämnats ut eller nekats | Namnen tas bort, statistiken finns kvar |
| Rapporterad borttappad | Tills låset är bytt eller nyckeln är återfunnen | Namnet tas bort efter 2 år |
| Konto för boende | Tills kunden tar bort personen | Kontot stängs direkt och raderas efter 30 dagar. Kvittenser följer raden ovan |
| Konto för administratör eller låssmed | Tills uppdraget upphör | Stängs direkt, raderas efter 30 dagar |
| Säkerhetslogg | 12 månader | Raderas |
| Kundens hela register när avtalet upphör | 30 dagar (för export) | Raderas |
| Backup | Löpande. GleSYS sparar en backup per dag i 14 dagar [bekräftas] | Raderade uppgifter försvinner ur backupen inom 14 dagar |
| Loggar hos Scaleway (mottagare, ämne, tid) | Så länge e-postdomänen är aktiv, enligt Scaleway | Vi ber om radering var tredje månad tills Scaleway kan ställa in en kortare tid. Mejlen innehåller så lite som möjligt |

**Bokföring:** fakturor görs inte i appen utan i låssmedens eget affärssystem. Därför gäller bokföringslagens sju år inte uppgifterna i appen. Om appen senare tar fram fakturaunderlag ska den här tabellen ses över.

**Att göra i koden:** appen raderar i dag bara gamla inloggningsförsök automatiskt. Den övriga gallringen ska byggas som ett schemalagt jobb, med tester, innan riktiga uppgifter läggs in. Säkerhetsloggen kan inte ändras, men gamla rader ska kunna raderas av gallringsjobbet och av ingenting annat.
