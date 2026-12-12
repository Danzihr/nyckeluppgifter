import { config } from './config.js';
// E-post. I utveckling hamnar mejlen i en lista i minnet (för tester). I drift används Scaleway (Paris).
export type Mail = { to: string; subject: string; text: string };
export const devOutbox: Mail[] = [];
export async function sendMail(m: Mail) {
  const mode = config.mailMode();
  if (mode === 'dev') { devOutbox.push(m); return; }
  if (mode === 'console') { devOutbox.push(m); console.log(`[MEJL till ${m.to}] ${m.subject}\n${m.text}`); return; }
  const r = await fetch(`https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails`, {
    method: 'POST',
    headers: { 'X-Auth-Token': process.env.SCW_SECRET_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({
      from: { email: process.env.MAIL_FROM, name: 'Nyckeluppgifter' },
      to: [{ email: m.to }], subject: m.subject, text: m.text,
      project_id: process.env.SCW_PROJECT_ID,
    }),
  });
  if (!r.ok) throw new Error('E-post kunde inte skickas: ' + r.status);
}
/** Aviseringar säger bara att det finns något nytt. Inga namn, nycklar eller adresser. */
export const newsMail = (to: string) => sendMail({
  to, subject: 'Något nytt i Nyckeluppgifter',
  text: `Det finns något nytt i Nyckeluppgifter.\n\nÖppna appen för att se det: ${config.publicUrl()}\n`,
});
