# Nyckeluppgifter

Nyckelregister för mekaniska låssystem: boende, styrelse, låssmed och ägare.

**Piloten använder bara testdata.** Lägg inte in riktiga personuppgifter eller låsscheman förrän GDPR-underlaget i `docs/gdpr/` är godkänt.

- `server/`: server (Node, Fastify) och databas (PostgreSQL med radskydd). Tester: `cd server && npm test`
- `web/`: appen (TypeScript, Vite)
- `docs/`: leverantörer, tester, backup, GDPR-utkast och skärmbilder
- **`docs/OVERLAMNING.md`: allt en ny utvecklare eller AI-agent behöver veta. Läs den först.**

Hemliga nycklar och lösenord ligger i miljövariabler på servern, aldrig här.
