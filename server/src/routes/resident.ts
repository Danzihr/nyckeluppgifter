import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, BadInput } from '../app.js';
import { asUser } from '../db.js';
import { Uuid, NamePart, mustBeMember, adminEmails } from '../common.js';
import { seclog } from '../seclog.js';
import { newsMail } from '../mail.js';

class TooMany extends Error { statusCode = 429; constructor() { super('Du har försökt många gånger. Vänta en stund och försök igen.'); } }

// Högst 20 försök per kvart och person, så att ingen kan prova sig fram till alla märkningar.
const tries = new Map<string, number[]>();
function lookupAllowed(uid: string) {
  const now = Date.now(), recent = (tries.get(uid) ?? []).filter(t => now - t < 15 * 60_000);
  if (recent.length >= 20) { tries.set(uid, recent); return false; }
  recent.push(now); tries.set(uid, recent); return true;
}
export const resetLookupLimit = () => tries.clear();
const norm = (s: string) => s.toUpperCase().replace(/[\s.\-]/g, '');
/** Det som står på nyckeln, delat i ord. "A 12", "A-12" och "a12" blir samma sak. Även hela texten ihop provas. */
export function markingTokens(s: string): string[] {
  const words = s.toUpperCase().split(/[\s,./]+/).map(norm).filter(Boolean);
  const all = norm(s.replace(/[,/]/g, ''));
  const pairs = words.slice(1).map((w, i) => words[i] + w);
  return [...new Set([...words, ...pairs, all])].filter(t => t && t.length <= 10);
}

export function residentRoutes(app: FastifyInstance) {
  // Mina nycklar: bara de som står på mig.
  app.get('/api/c/:cid/my/keys', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    return asUser(uid, async c => {
      await mustBeMember(c, cid);
      return (await c.query(
        `select kc.id, kc.serial, kc.status, k.designation, coalesce(k.plain_name, k.name) as name
           from key_copies kc join keys k on k.id = kc.key_id
          where kc.customer_id = $1 and kc.holder_user_id = $2 and kc.status in ('utlamnad','rapporterad_borttappad')
          order by k.designation, kc.serial`, [cid, uid])).rows;
    });
  });

  // Priset som styrelsen har valt för boende. Själva nycklarna listas inte: den boende läser av märkningen på sin nyckel.
  app.get('/api/c/:cid/orderable', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    return asUser(uid, async c => {
      await mustBeMember(c, cid);
      return { price: (await c.query(`select app.resident_price($1, 'nyckel') p`, [cid])).rows[0].p };
    });
  });

  // Läs av nyckeln: den boende skriver märkningen som står på nyckeln. Servern letar bara bland nycklar
  // som den boende får beställa (databasen filtrerar också). Det som skrevs sparas och loggas aldrig.
  app.post('/api/c/:cid/key-lookup', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    const b = z.object({ marking: z.string().max(40) }).parse(req.body);
    if (!lookupAllowed(uid)) throw new TooMany();
    const tokens = markingTokens(b.marking);
    if (!tokens.length) throw new BadInput('Skriv bokstäverna och siffrorna som står på nyckeln.');
    return asUser(uid, async c => {
      const role = await mustBeMember(c, cid);
      const unit = (await c.query('select app.my_unit($1) u', [cid])).rows[0].u;
      const keys = (await c.query(
        `select k.id, k.designation, coalesce(k.plain_name, k.name) as name, k.resident_orderable, k.apartment_unit from keys k where k.customer_id = $1`, [cid])).rows
        .filter(k => role === 'admin' || (k.resident_orderable && (!k.apartment_unit || k.apartment_unit === unit)));
      const hit = keys.find(k => tokens.includes(norm(k.designation)));
      if (!hit) return { found: false };
      return { found: true, key: { id: hit.id, designation: hit.designation, name: hit.name } };
    });
  });

  app.get('/api/c/:cid/my/orders', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    return asUser(uid, async c => {
      await mustBeMember(c, cid);
      return (await c.query(
        `select o.id, o.number, o.status, o.pickup_name, o.created_at,
                json_agg(json_build_object('designation', i.key_designation, 'name', i.key_name, 'quantity', i.quantity)) items
           from orders o join order_items i on i.order_id = o.id
          where o.customer_id = $1 and o.created_by = $2 group by o.id order by o.created_at desc limit 50`, [cid, uid])).rows;
    });
  });

  // Beställ nyckel. Jag eller någon annan (för- och efternamn krävs).
  app.post('/api/c/:cid/orders', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    const b = z.object({
      items: z.array(z.object({ key_id: Uuid, quantity: z.number().int().min(1).max(5) })).min(1).max(10),
      pickup: z.union([z.object({ self: z.literal(true) }), z.object({ first: NamePart, last: NamePart.refine(s => s.length >= 2) })]),
    }).parse(req.body);
    return asUser(uid, async c => {
      const role = await mustBeMember(c, cid);
      const me = (await c.query('select name from users where id = $1', [uid])).rows[0];
      const unit = (await c.query('select app.my_unit($1) u', [cid])).rows[0].u;
      const other = !('self' in b.pickup);
      const pickup = 'self' in b.pickup ? me.name : `${b.pickup.first} ${b.pickup.last}`.replace(/\s+/g, ' ');
      // Kontrollera varje nyckel: synlig för mig (RLS) och beställbar.
      const ids = b.items.map(i => i.key_id);
      const keys = (await c.query(
        `select k.id, k.resident_orderable, k.apartment_unit from keys k where k.id = any($1) and k.customer_id = $2`, [ids, cid])).rows;
      if (keys.length !== new Set(ids).size) throw new BadInput('Nyckeln finns inte.');
      if (role === 'resident' && keys.some(k => !k.resident_orderable || (k.apartment_unit && k.apartment_unit !== unit))) throw new BadInput('Den nyckeln kan du inte beställa.');
      const o = (await c.query(
        `insert into orders (customer_id, status, created_by, orderer_name, unit, pickup_name, pickup_is_other, payer)
         values ($1,'vantar',$2,$3,$4,$5,$6,'resident') returning id, number`, [cid, uid, me.name, unit, pickup, other])).rows[0];
      for (const it of b.items) {
        // Märkning, namn och systemnummer fylls i av databasen.
        await c.query(`insert into order_items (order_id, customer_id, key_id, key_designation, key_name, system_number, quantity) values ($1,$2,$3,'','','',$4)`,
          [o.id, cid, it.key_id, it.quantity]);
      }
      for (const e of await adminEmails(c, cid)) await newsMail(e);
      return o;
    });
  });

  // Jag har tappat en nyckel. Den blir "rapporterad borttappad", aldrig "spärrad".
  app.post('/api/c/:cid/lost', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    const b = z.object({ copy_id: Uuid }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeMember(c, cid);
      const kc = (await c.query(`select id, holder_name, unit, status from key_copies where id = $1 and customer_id = $2 and holder_user_id = $3`, [b.copy_id, cid, uid])).rows[0];
      if (!kc || kc.status !== 'utlamnad') throw new BadInput('Nyckeln finns inte.');
      await c.query(`update key_copies set status = 'rapporterad_borttappad' where id = $1`, [kc.id]);
      const r = (await c.query(`insert into lost_reports (customer_id, key_copy_id, reported_by, holder_name, unit) values ($1,$2,$3,$4,$5) returning id`,
        [cid, kc.id, uid, kc.holder_name, kc.unit])).rows[0];
      await seclog(c, uid, 'lost_reported', { customer: cid, target: r.id });
      for (const e of await adminEmails(c, cid)) await newsMail(e);
      return { ok: true };
    });
  });
}
