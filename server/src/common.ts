import { z } from 'zod';
import type { Db } from './db.js';
import { Forbidden } from './app.js';

// Namn får bara innehålla bokstäver, mellanslag, bindestreck och apostrof. Inga siffror, så att ingen kod kan skrivas in.
export const NamePart = z.string().trim().regex(/^[\p{L}][\p{L} '\-.]{0,39}$/u, 'Bara bokstäver');
export const FullName = z.string().trim().regex(/^[\p{L}][\p{L} '\-.]{2,80}$/u, 'Bara bokstäver');
export const Uuid = z.string().uuid();
// Underskrift: en PNG-bild från rutan på skärmen, högst 150 kB.
export const Signature = z.string().max(200_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/);

export async function roleIn(c: Db, cid: string): Promise<'admin' | 'resident' | null> {
  return (await c.query('select app.role_in($1) r', [cid])).rows[0].r;
}
export async function mustBeAdmin(c: Db, cid: string) {
  if ((await roleIn(c, cid)) !== 'admin') throw new Forbidden();
}
export async function mustBeMember(c: Db, cid: string) {
  const r = await roleIn(c, cid);
  if (!r) throw new Forbidden();
  return r;
}
export async function myLocksmith(c: Db): Promise<string> {
  const r = (await c.query('select app.my_locksmith() id')).rows[0].id;
  if (!r) throw new Forbidden();
  return r;
}
export async function mustBeOwner(c: Db) {
  if (!(await c.query('select app.is_owner() o')).rows[0].o) throw new Forbidden();
}
/** Mejlar alla administratörer hos kunden att det finns något nytt. Innehåller inga detaljer. */
export async function adminEmails(c: Db, cid: string): Promise<string[]> {
  return (await c.query('select app.admin_emails($1) e', [cid])).rows.map(r => r.e);
}
