import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, BadInput } from '../app.js';
import { asUser, type Db } from '../db.js';
import { Uuid, FullName, Signature, mustBeAdmin } from '../common.js';
import { getOrder, addCopies, itemsText } from '../orders.js';
import { seclog } from '../seclog.js';
import { encrypt } from '../crypto.js';
import { sendMail, newsMail } from '../mail.js';

const P = z.object({ cid: Uuid });
const PO = z.object({ cid: Uuid, oid: Uuid });

async function orderOf(c: Db, cid: string, oid: string) {
  const o = await getOrder(c, oid);
  if (!o || o.customer_id !== cid) throw new BadInput('Beställningen finns inte.');
  return o;
}

export function adminRoutes(app: FastifyInstance) {
  // Alla beställningar hos kunden
  app.get('/api/c/:cid/orders', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      return (await c.query(
        `select o.id, o.number, o.kind, o.status, o.orderer_name, o.unit, o.pickup_name, o.pickup_is_other, o.payer, o.created_at,
                json_agg(json_build_object('designation', i.key_designation, 'name', i.key_name, 'quantity', i.quantity)) items
           from orders o join order_items i on i.order_id = o.id where o.customer_id = $1
          group by o.id order by (o.status = 'vantar') desc, o.created_at desc limit 200`, [cid])).rows;
    });
  });

  // Godkänn. Har kunden ingen ansluten låssmed mejlas beställningen till kundens egen låssmed.
  app.post('/api/c/:cid/orders/:oid/approve', async req => {
    const uid = await requireUser(req);
    const { cid, oid } = PO.parse(req.params);
    const b = z.object({ payer: z.enum(['resident', 'customer']).default('resident') }).parse(req.body ?? {});
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const o = await orderOf(c, cid, oid);
      if (o.status !== 'vantar') throw new BadInput('Beställningen är redan hanterad.');
      await c.query(`update orders set payer = $2 where id = $1`, [oid, b.payer]);
      await c.query(`update orders set status = 'godkand', decided_by = $2, decided_at = now() where id = $1`, [oid, uid]);
      await seclog(c, uid, 'order_approved', { customer: cid, target: oid });
      const cu = (await c.query('select name, locksmith_id, own_locksmith_email from customers where id = $1', [cid])).rows[0];
      if (!cu.locksmith_id) {
        if (!cu.own_locksmith_email) throw new BadInput('Lägg in er låssmeds e-post under Mer först.');
        // Mejlet innehåller bara det låssmeden behöver för jobbet. Inga koder finns i registret.
        await sendMail({ to: cu.own_locksmith_email, subject: `Beställning ${o.number} från ${cu.name}`, text: [
          `Hej!`, ``, `${cu.name} beställer:`,
          ...o.items.map((i: any) => `- ${i.quantity} st ${i.key_designation} (${i.key_name}), låssystem ${i.system_number}`),
          ``, `Hämtas av: ${o.pickup_name}. Kontrollera legitimation på just den personen.`,
          `Betalas av: ${b.payer === 'customer' ? cu.name + ' (faktura)' : 'den som hämtar'}.`,
          `Beställningsnummer: ${o.number}.`, ``, `Skickat via Nyckeluppgifter.`].join('\n') });
        await c.query('update orders set emailed_to_own_locksmith_at = now() where id = $1', [oid]);
      } else {
        for (const e of (await c.query('select app.locksmith_emails($1) e', [cid])).rows) await newsMail(e.e);
      }
      return { ok: true };
    });
  });

  app.post('/api/c/:cid/orders/:oid/deny', async req => {
    const uid = await requireUser(req);
    const { cid, oid } = PO.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const o = await orderOf(c, cid, oid);
      if (o.status !== 'vantar') throw new BadInput('Beställningen är redan hanterad.');
      await c.query(`update orders set status = 'nekad', decided_by = $2, decided_at = now() where id = $1`, [oid, uid]);
      await seclog(c, uid, 'order_denied', { customer: cid, target: oid });
      return { ok: true };
    });
  });

  // Utan låssmed: styrelsen markerar själv att det är klart och att det är hämtat.
  app.post('/api/c/:cid/orders/:oid/ready', async req => {
    const uid = await requireUser(req);
    const { cid, oid } = PO.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      await orderOf(c, cid, oid);
      await c.query(`update orders set status = 'klar', ready_at = now(), ready_by = $2 where id = $1`, [oid, uid]);
      await seclog(c, uid, 'order_ready', { customer: cid, target: oid });
      return { ok: true };
    });
  });
  app.post('/api/c/:cid/orders/:oid/picked-up', async req => {
    const uid = await requireUser(req);
    const { cid, oid } = PO.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const o = await orderOf(c, cid, oid);
      if (o.status !== 'klar') throw new BadInput('Beställningen är inte klar.');
      const nrs = await addCopies(c, o);
      await c.query(`update orders set status = 'utlamnad', handed_out_at = now() where id = $1`, [oid]);
      await seclog(c, uid, 'handout', { customer: cid, target: oid, detail: { by: 'admin_no_locksmith' } });
      return { ok: true, serials: nrs };
    });
  });

  // Registret: låssystem, nycklar, cylindrar och vem som har vad. Bara kundens administratörer.
  app.get('/api/c/:cid/register', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const systems = (await c.query('select id, name, manufacturer, system_number from lock_systems where customer_id = $1 order by name', [cid])).rows;
      const cylinders = (await c.query('select id, system_id, designation, location from cylinders where customer_id = $1 order by designation', [cid])).rows;
      const keys = (await c.query(
        `select k.id, k.system_id, k.designation, k.name, k.plain_name, k.apartment_unit, k.resident_orderable,
                coalesce(array_agg(kc.cylinder_id) filter (where kc.cylinder_id is not null), '{}') cylinder_ids
           from keys k left join key_cylinders kc on kc.key_id = k.id where k.customer_id = $1 group by k.id order by k.designation`, [cid])).rows;
      const copies = (await c.query(
        `select id, key_id, serial, status, holder_user_id, holder_name, unit, since from key_copies where customer_id = $1 order by serial`, [cid])).rows;
      return { systems, cylinders, keys, copies };
    });
  });

  // Sök på namn, lägenhet eller märkning
  app.get('/api/c/:cid/search', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const { q } = z.object({ q: z.string().trim().min(1).max(40) }).parse(req.query);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
      return (await c.query(
        `select kc.id, kc.serial, kc.status, kc.holder_name, kc.unit, k.designation, k.name
           from key_copies kc join keys k on k.id = kc.key_id
          where kc.customer_id = $1 and kc.status in ('utlamnad','rapporterad_borttappad')
            and (kc.holder_name ilike $2 or kc.unit ilike $2 or k.designation ilike $2)
          order by kc.unit nulls last, kc.holder_name limit 100`, [cid, like])).rows;
    });
  });

  // Export av vem som har vad. Loggas.
  app.get('/api/c/:cid/export.csv', async (req, reply) => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const rows = await asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const r = (await c.query(
        `select k.designation, coalesce(k.plain_name, k.name) name, kc.serial, kc.status, coalesce(kc.holder_name,'') holder, coalesce(kc.unit,'') unit, kc.since
           from key_copies kc join keys k on k.id = kc.key_id where kc.customer_id = $1 order by k.designation, kc.serial`, [cid])).rows;
      await seclog(c, uid, 'export', { customer: cid, detail: { rows: r.length } });
      return r;
    });
    const esc = (v: any) => { const s = String(v ?? ''); return /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`; };
    const st: Record<string, string> = { lager: 'I förrådet', utlamnad: 'Utlämnad', rapporterad_borttappad: 'Rapporterad borttappad', aterlamnad: 'Återlämnad' };
    const csv = '﻿Märkning;Nyckel;Löpnummer;Status;Innehavare;Lägenhet;Sedan\n' +
      rows.map(r => [r.designation, r.name, r.serial, st[r.status], r.holder, r.unit, r.since.toISOString().slice(0, 10)].map(esc).join(';')).join('\n');
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="nyckelregister.csv"');
    return csv;
  });

  // Lämna ut nycklar ur förrådet mot kvittens: legitimation kontrollerad och underskrift.
  app.post('/api/c/:cid/handout', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({
      copy_ids: z.array(Uuid).min(1).max(20),
      recipient_name: FullName,
      holder_user_id: Uuid.nullable().default(null),
      unit: z.string().trim().max(20).regex(/^[\p{L}0-9 -]*$/u).optional(),
      id_checked: z.literal(true),
      signature: Signature,
    }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const me = (await c.query('select name from users where id = $1', [uid])).rows[0];
      const cs = (await c.query(
        `select kc.id, kc.serial, k.designation from key_copies kc join keys k on k.id = kc.key_id
          where kc.id = any($1) and kc.customer_id = $2 and kc.status = 'lager' for update of kc`, [b.copy_ids, cid])).rows;
      if (cs.length !== new Set(b.copy_ids).size) throw new BadInput('Någon av nycklarna finns inte längre i förrådet.');
      if (b.holder_user_id) {
        const m = (await c.query('select 1 from memberships where customer_id = $1 and user_id = $2', [cid, b.holder_user_id])).rows[0];
        if (!m) throw new BadInput('Personen finns inte.');
      }
      await c.query(`update key_copies set status = 'utlamnad', holder_user_id = $2, holder_name = $3, unit = $4, since = current_date where id = any($1)`,
        [b.copy_ids, b.holder_user_id, b.recipient_name, b.unit || null]);
      const items = cs.map(x => `${x.designation}-${x.serial}`).join(', ');
      await c.query(`insert into receipts (customer_id, recipient_name, items, id_checked_by, id_checked_by_name, signature_enc) values ($1,$2,$3,$4,$5,$6)`,
        [cid, b.recipient_name, items, uid, me.name, encrypt(b.signature)]);
      await seclog(c, uid, 'id_checked', { customer: cid, detail: { by: uid } });
      await seclog(c, uid, 'handout', { customer: cid, detail: { copies: b.copy_ids.length } });
      return { ok: true, items };
    });
  });

  app.get('/api/c/:cid/receipts', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      return (await c.query('select id, recipient_name, items, id_checked_by_name, created_at from receipts where customer_id = $1 order by created_at desc limit 200', [cid])).rows;
    });
  });

  // Borttappade nycklar
  app.get('/api/c/:cid/lost', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      return (await c.query(
        `select l.id, l.holder_name, l.unit, l.created_at, l.decision, l.lock_changed_at, k.designation, coalesce(k.plain_name, k.name) name, kc.serial,
                (select string_agg(cy.location, ', ' order by cy.location) from key_cylinders x join cylinders cy on cy.id = x.cylinder_id where x.key_id = k.id) doors
           from lost_reports l join key_copies kc on kc.id = l.key_copy_id join keys k on k.id = kc.key_id
          where l.customer_id = $1 order by (l.decision is null) desc, l.created_at desc`, [cid])).rows;
    });
  });

  // Styrelsen rapporterar åt någon
  app.post('/api/c/:cid/lost-for', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({ copy_id: Uuid }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const kc = (await c.query(`select id, holder_name, unit from key_copies where id = $1 and customer_id = $2 and status = 'utlamnad'`, [b.copy_id, cid])).rows[0];
      if (!kc) throw new BadInput('Nyckeln finns inte.');
      await c.query(`update key_copies set status = 'rapporterad_borttappad' where id = $1`, [kc.id]);
      await c.query(`insert into lost_reports (customer_id, key_copy_id, reported_by, holder_name, unit) values ($1,$2,$3,$4,$5)`,
        [cid, kc.id, uid, kc.holder_name ?? '', kc.unit]);
      await seclog(c, uid, 'lost_reported', { customer: cid, target: kc.id });
      return { ok: true };
    });
  });

  // Byt låset eller vänta. Byt = beställning av låsbyte till låssmeden.
  app.post('/api/c/:cid/lost/:lid/decide', async req => {
    const uid = await requireUser(req);
    const { cid, lid } = z.object({ cid: Uuid, lid: Uuid }).parse(req.params);
    const b = z.object({ decision: z.enum(['byt', 'vanta']) }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const l = (await c.query(`select l.id, l.decision, kc.key_id from lost_reports l join key_copies kc on kc.id = l.key_copy_id
                                 where l.id = $1 and l.customer_id = $2 for update of l`, [lid, cid])).rows[0];
      if (!l) throw new BadInput('Finns inte.');
      if (l.decision === 'byt') throw new BadInput('Låsbyte är redan beställt.');
      await c.query('update lost_reports set decision = $2, decided_by = $3, decided_at = now() where id = $1', [lid, b.decision, uid]);
      await seclog(c, uid, 'lost_decided', { customer: cid, target: lid, detail: { decision: b.decision } });
      if (b.decision === 'vanta') return { ok: true };
      const me = (await c.query('select name from users where id = $1', [uid])).rows[0];
      const out = (await c.query(`select count(*)::int n from key_copies where key_id = $1 and status in ('utlamnad','rapporterad_borttappad')`, [l.key_id])).rows[0].n;
      const o = (await c.query(
        `insert into orders (customer_id, kind, status, created_by, orderer_name, pickup_name, payer, lost_report_id, decided_by, decided_at)
         values ($1,'lasbyte','vantar',$2,$3,$3,'customer',$4,$2,now()) returning id`, [cid, uid, me.name, lid])).rows[0];
      await c.query(`insert into order_items (order_id, customer_id, key_id, key_designation, key_name, system_number, quantity) values ($1,$2,$3,'','','',$4)`,
        [o.id, cid, l.key_id, Math.max(1, Math.min(50, out))]);
      // Låsbyte är godkänt av styrelsen direkt.
      await c.query(`update orders set status = 'godkand' where id = $1`, [o.id]);
      await seclog(c, uid, 'order_approved', { customer: cid, target: o.id, detail: { kind: 'lasbyte' } });
      const cu = (await c.query('select name, locksmith_id, own_locksmith_email from customers where id = $1', [cid])).rows[0];
      const full = await getOrder(c, o.id);
      if (!cu.locksmith_id && cu.own_locksmith_email) {
        await sendMail({ to: cu.own_locksmith_email, subject: `Brådskande låsbyte, beställning ${full.number} från ${cu.name}`,
          text: `Hej!\n\n${cu.name} beställer låsbyte efter en borttappad nyckel:\n${itemsText(full)}, låssystem ${full.items[0].system_number}.\nKontaktperson: ${me.name}.\n\nSkickat via Nyckeluppgifter.` });
      } else {
        for (const e of (await c.query('select app.locksmith_emails($1) e', [cid])).rows) await newsMail(e.e);
      }
      return { ok: true, order_id: o.id };
    });
  });

  // Pris till boende: låssmedens pris eller eget pris
  app.get('/api/c/:cid/prices', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const cu = (await c.query('select price_mode, locksmith_id from customers where id = $1', [cid])).rows[0];
      const ls = (await c.query('select item, price_kr from locksmith_prices where locksmith_id = $1', [cu.locksmith_id])).rows;
      const own = (await c.query('select item, price_kr from customer_prices where customer_id = $1', [cid])).rows;
      return { mode: cu.price_mode, locksmith: ls, own };
    });
  });
  app.put('/api/c/:cid/prices', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({ mode: z.enum(['locksmith', 'own']), own: z.object({ nyckel: z.number().int().min(0).max(100000) }).optional() }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      if (b.mode === 'own') {
        if (!b.own) throw new BadInput('Skriv ert pris.');
        await c.query(`insert into customer_prices (customer_id, item, price_kr) values ($1,'nyckel',$2)
                       on conflict (customer_id, item) do update set price_kr = excluded.price_kr`, [cid, b.own.nyckel]);
      }
      await c.query('update customers set price_mode = $2 where id = $1', [cid, b.mode]);
      await seclog(c, uid, 'prices_changed', { customer: cid, detail: { mode: b.mode } });
      return { ok: true };
    });
  });

  // Boende
  app.get('/api/c/:cid/residents', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      return (await c.query(`select u.id, u.name, u.email, m.unit, m.role from memberships m join users u on u.id = m.user_id
                              where m.customer_id = $1 order by m.role, m.unit nulls last, u.name`, [cid])).rows;
    });
  });
  app.post('/api/c/:cid/residents', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({ name: FullName, email: z.string().trim().toLowerCase().email().max(120),
      unit: z.string().trim().max(20).regex(/^[\p{L}0-9 -]*$/u) }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      const managedByLs = (await c.query('select residents_by_locksmith r from customers where id = $1', [cid])).rows[0].r;
      if (managedByLs) throw new BadInput('Låssmeden sköter era boende.');
      const id = crypto.randomUUID();
      await c.query('insert into users (id, email, name) values ($1,$2,$3)', [id, b.email, b.name]).catch(e => {
        if (e.code === '23505') throw new BadInput('E-postadressen används redan.'); throw e; });
      await c.query(`insert into memberships (customer_id, user_id, role, unit) values ($1,$2,'resident',$3)`, [cid, id, b.unit || null]);
      await seclog(c, uid, 'role_granted', { customer: cid, target: id, detail: { role: 'resident' } });
      return { id };
    });
  });
}

// Lägg nycklar i förrådet (styrelsen). Används när nycklar finns men inte är utlämnade.
export function stockRoutes(app: FastifyInstance) {
  app.post('/api/c/:cid/stock', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({ key_id: Uuid, quantity: z.number().int().min(1).max(50) }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeAdmin(c, cid);
      for (let i = 0; i < b.quantity; i++) {
        const n = (await c.query('select app.next_serial($1) n', [b.key_id])).rows[0].n;
        if (!n) throw new BadInput('Nyckeln finns inte.');
        await c.query(`insert into key_copies (customer_id, key_id, serial, status) select $1,$2,$3,'lager' where exists (select 1 from keys where id = $2 and customer_id = $1)`, [cid, b.key_id, n]);
      }
      return { ok: true };
    });
  });
}
