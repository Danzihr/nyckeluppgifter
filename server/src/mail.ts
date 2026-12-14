import { config } from './config.js';
import nodemailer from 'nodemailer';

// SMTP, t.ex. Loopia (Stockholm). Krypterad anslutning krävs (port 465, TLS).
let smtp: nodemailer.Transporter | null = null;
const smtpTransport = () => smtp ??= nodemailer.createTransport({
  host: process.env.SMTP_HOST ?? 'mailcluster.loopia.se', port: Number(process.env.SMTP_PORT ?? 465), secure: true,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, tls: { minVersion: 'TLSv1.2' },
});
// E-post. I utveckling hamnar mejlen i en lista i minnet (för tester). I drift används SMTP (Loopia) eller Scaleway (Paris).
export type Mail = { to: string; subject: string; text: string };
export const devOutbox: Mail[] = [];
export async function sendMail(m: Mail) {
  const mode = config.mailMode();
  if (mode === 'dev') { devOutbox.push(m); return; }
  if (mode === 'console') { devOutbox.push(m); console.log(`[MEJL till ${m.to}] ${m.subject}\n${m.text}`); return; }
  if (mode === 'smtp') {
    await smtpTransport().sendMail({ from: { name: 'Nyckeluppgifter', address: process.env.MAIL_FROM ?? process.env.SMTP_USER ?? '' }, to: m.to, subject: m.subject, text: m.text });
    return;
  }
  const r = await fetch(`https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails`, {
    method: 'POST',
    headers: { 'X-Auth-Token': process.env.SCW_SECRET_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({
      from: { email: process.env.MAIL_FROM, name: 'Nyckeluppgifter' },
      to: [{ email: m.to }], subject: m.subject, text: m.text,
      project_id: process.env.SCW_PROJECT_ID,
    }),
  });
  if (!r.ok) {
    // Scalewaysvarets korta felmeddelande, utan e-postadresser, så att felet går att förstå.
    const body = await r.json().catch(() => ({})) as { message?: unknown };
    const why = String(body.message ?? '').replace(/\S+@\S+/g, '(adress)').slice(0, 150);
    throw new Error(`E-post kunde inte skickas: ${r.status}${why ? ' ' + why : ''}`);
  }
}
/** Aviseringar säger bara att det finns något nytt. Inga namn, nycklar eller adresser. */
export const newsMail = (to: string) => sendMail({
  to, subject: 'Något nytt i Nyckeluppgifter',
  text: `Det finns något nytt i Nyckeluppgifter.\n\nÖppna appen för att se det: ${config.publicUrl()}\n`,
});
