import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, BadInput } from '../app.js';
import { asUser } from '../db.js';
import { Uuid, FullName, Signature, myLocksmith } from '../common.js';
import { getOrder, addCopies } from '../orders.js';
import { seclog } from '../seclog.js';
import { encrypt } from '../crypto.js';
import { newsMail } from '../mail.js';

// Låssmeden ser bara godkända beställningar hos sina egna kunder (databasen filtrerar också).
// Låssmeden ser aldrig vem som har vilken nyckel, kvittenser, historik eller de boende.
export function locksmithRoutes(app: FastifyInstance) {
  app.get('/api/ls/orders', async req => {
    const uid = await requireUser(req);
    const { q } = z.object({ q: z.string().trim().max(40).optional() }).parse(req.query);
    return asUser(uid, async c => {
      await myLocksmith(c);
      const like = q ? '%' + q.replace(/[%_\\]/g, '\\$&') + '%' : null;
      return (await c.query(
        `select o.id, o.number, o.kind, o.status, o.pickup_name, o.pickup_is_other, o.payer, o.decided_at, cu.id customer_id, cu.name customer_name,
                json_agg(json_build_object('designation', i.key_designation, 'name', i.key_name, 'system_number', i.system_number, 'quantity', i.quantity)) items
           from orders o join customers cu on cu.id = o.customer_id join order_items i on i.order_id = o.id
          where o.status in ('godkand','klar') and cu.locksmith_id = app.my_locksmith()
            and ($1::text is null or cu.name ilike $1 or o.pickup_name ilike $1 or i.key_designation ilike $1 or i.system_number ilike $1 or o.number::text = $2)
          group by o.id, cu.id order by (o.kind = 'lasbyte') desc, o.decided_at`, [like, q ?? ''])).rows;
    });
  });

  app.post('/api/ls/orders/:oid/ready', async req => {
    const uid = await requireUser(req);
    const { oid } = z.object({ oid: Uuid }).parse(req.params);
    return asUser(uid, async c => {
      await myLocksmith(c);
      const o = await getOrder(c, oid);
      if (!o || o.status !== 'godkand') throw new BadInput('Beställningen finns inte.');
      await c.query(`update orders set status = 'klar', ready_at = now(), ready_by = $2 where id = $1`, [oid, uid]);
      await seclog(c, uid, 'order_ready', { customer: o.customer_id, target: oid });
      // Den som beställde får veta att det finns något nytt. Inga detaljer i mejlet.
      const e = (await c.query('select app.admin_emails($1) e', [o.customer_id])).rows;
      for (const x of e) await newsMail(x.e);
      return { ok: true };
    });
  });

  // Utlämning: legitimation kontrolleras på just den person som står i beställningen, och mottagaren skriver under.
  app.post('/api/ls/orders/:oid/handout', async req => {
    const uid = await requireUser(req);
    const { oid } = z.object({ oid: Uuid }).parse(req.params);
    const b = z.object({ recipient_name: FullName, id_checked: z.literal(true), signature: Signature }).parse(req.body);
    return asUser(uid, async c => {
      await myLocksmith(c);
      const o = await getOrder(c, oid);
      if (!o || o.status !== 'klar') throw new BadInput('Beställningen är inte klar att lämna ut.');
      const norm = (s: string) => s.toLocaleLowerCase('sv').replace(/\s+/g, ' ').trim();
      if (norm(b.recipient_name) !== norm(o.pickup_name)) throw new BadInput(`Bara ${o.pickup_name} får hämta.`);
      const me = (await c.query('select name from users where id = $1', [uid])).rows[0];
      const items = o.items.map((i: any) => `${i.quantity} st ${i.key_designation}`).join(', ');
      await c.query(`insert into receipts (customer_id, order_id, recipient_name, items, id_checked_by, id_checked_by_name, signature_enc) values ($1,$2,$3,$4,$5,$6,$7)`,
        [o.customer_id, oid, o.pickup_name, items, uid, me.name, encrypt(b.signature)]);
      await addCopies(c, o);
      // Efter utlämningen får låssmeden inte längre se beställningen, så statusen sätts av en databasfunktion.
      await c.query('select app.ls_handed_out($1)', [oid]);
      await seclog(c, uid, 'id_checked', { customer: o.customer_id, target: oid, detail: { by: uid } });
      await seclog(c, uid, 'handout', { customer: o.customer_id, target: oid });
      return { ok: true };
    });
  });

  // Mina kunder: namn, adminkonton och låssystemens nummer. Inget annat.
  app.get('/api/ls/customers', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      await myLocksmith(c);
      return (await c.query(
        `select cu.id, cu.name, cu.type,
                (select coalesce(json_agg(json_build_object('name', u.name, 'email', u.email, 'phone', u.phone)), '[]') from memberships m join users u on u.id = m.user_id
                  where m.customer_id = cu.id and m.role = 'admin') admins,
                (select coalesce(json_agg(json_build_object('name', s.name, 'system_number', s.system_number)), '[]') from lock_systems s where s.customer_id = cu.id) systems
           from customers cu where cu.locksmith_id = app.my_locksmith() order by cu.name`)).rows;
    });
  });

  app.get('/api/ls/prices', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      const ls = await myLocksmith(c);
      return (await c.query('select item, price_kr from locksmith_prices where locksmith_id = $1', [ls])).rows;
    });
  });
  app.put('/api/ls/prices', async req => {
    const uid = await requireUser(req);
    const b = z.object({ nyckel: z.number().int().min(0).max(100000), lasbyte_cylinder: z.number().int().min(0).max(100000) }).parse(req.body);
    return asUser(uid, async c => {
      const ls = await myLocksmith(c);
      for (const [item, p] of Object.entries(b))
        await c.query(`insert into locksmith_prices (locksmith_id, item, price_kr) values ($1,$2,$3)
                       on conflict (locksmith_id, item) do update set price_kr = excluded.price_kr`, [ls, item, p]);
      await seclog(c, uid, 'prices_changed', { detail: { locksmith: ls } });
      return { ok: true };
    });
  });
}
