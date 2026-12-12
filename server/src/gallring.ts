import { asSystem } from './db.js';

/** Gallrar enligt docs/gdpr/3-gallring.md. Reglerna ligger i databasfunktionen app.gallra(). */
export async function gallra(): Promise<Record<string, number>> {
  return asSystem(async c => (await c.query('select app.gallra() n')).rows[0].n);
}

/** Kör direkt och sedan en gång per dygn. */
export function startGallring() {
  const run = () => gallra().catch(e => console.error('Gallringen misslyckades:', e.message));
  run();
  setInterval(run, 24 * 60 * 60 * 1000).unref();
}
