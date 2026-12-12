import type { Db } from './db.js';
import { BadInput } from './app.js';

/** Beställningen med rader, så som den som frågar får se den (RLS avgör). */
export async function getOrder(c: Db, oid: string) {
  const o = (await c.query(
    `select o.id, o.customer_id, o.number, o.kind, o.status, o.orderer_name, o.unit, o.pickup_name, o.pickup_is_other,
            o.payer, o.created_by, o.created_at, o.decided_at, o.ready_at, o.lost_report_id
       from orders o where o.id = $1`, [oid])).rows[0];
  if (!o) return null;
  o.items = (await c.query('select key_id, key_designation, key_name, system_number, quantity from order_items where order_id = $1', [oid])).rows;
  return o;
}

/** Registrerar de nya nycklarna på den som beställde, med nästa löpnummer. */
export async function addCopies(c: Db, o: any) {
  if (o.kind !== 'nyckel') return [];
  const out: string[] = [];
  for (const it of o.items) {
    for (let i = 0; i < it.quantity; i++) {
      const n = (await c.query('select app.next_serial($1) n', [it.key_id])).rows[0].n;
      if (!n) throw new BadInput('Nyckeln finns inte.');
      await c.query(
        `insert into key_copies (customer_id, key_id, serial, status, holder_user_id, holder_name, unit) values ($1,$2,$3,'utlamnad',$4,$5,$6)`,
        [o.customer_id, it.key_id, n, o.created_by, o.orderer_name, o.unit]);
      out.push(`${it.key_designation}-${n}`);
    }
  }
  return out;
}

export const itemsText = (o: any) => o.items.map((i: any) => `${i.quantity} st ${i.key_designation} (${i.key_name})`).join(', ');
