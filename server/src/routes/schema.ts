import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, BadInput, Forbidden } from '../app.js';
import { asUser, type Db } from '../db.js';
import { Uuid } from '../common.js';
import { seclog } from '../seclog.js';

// Låsschemat: låssystem, cylindrar (dörrar), nycklar och vilka dörrar varje nyckel passar i.
// Får ändras av ägaren, kundens anslutna låssmed, eller kundens administratör när kunden saknar ansluten låssmed.
// Databasen kontrollerar samma sak (app.can_edit_schema i 004_schema_editors.sql).
// Här finns aldrig någon uppgift om vem som har vilken nyckel. Koder (fem siffror i rad eller fler) stoppas.

export const NoCode = (max: number) => z.string().trim().min(1).max(max).refine(s => !/[0-9]{5,}/.test(s.replace(/[\s-]/g, '')), 'Skriv aldrig koder, bara namn och plats.');
export const Desig = z.string().trim().regex(/^[A-Za-zÅÄÖåäö0-9-]{1,8}$/, 'Märkningen får vara högst 8 tecken: bokstäver, siffror och bindestreck.');
const SysNr = z.string().trim().regex(/^[A-Za-z0-9 -]{1,20}$/, 'Systemnumret får vara högst 20 tecken: bokstäver, siffror och bindestreck.');
const Unit = z.string().trim().max(20).regex(/^[\p{L}0-9 -]*$/u).refine(s => !/[0-9]{5,}/.test(s), 'Skriv aldrig koder');

async function mustEdit(c: Db, cid: string) {
  if (!(await c.query('select app.can_edit_schema($1) ok', [cid])).rows[0].ok) throw new Forbidden();
}
const dup = (e: any, what: string) => { if (e?.code === '23505') throw new BadInput(`${what} finns redan.`); throw e; };

export async function readSchema(c: Db, cid: string) {
  return {
    systems: (await c.query('select id, name, manufacturer, system_number from lock_systems where customer_id = $1 order by name', [cid])).rows,
    cylinders: (await c.query('select id, system_id, designation, location from cylinders where customer_id = $1 order by designation', [cid])).rows,
    keys: (await c.query(`select k.id, k.system_id, k.designation, k.name, k.plain_name, k.apartment_unit, k.resident_orderable,
        coalesce(array_agg(kc.cylinder_id) filter (where kc.cylinder_id is not null), '{}') cylinder_ids
        from keys k left join key_cylinders kc on kc.key_id = k.id where k.customer_id = $1 group by k.id order by k.designation`, [cid])).rows,
  };
}

export function schemaRoutes(app: FastifyInstance) {
  const P = z.object({ cid: Uuid });

  app.get('/api/c/:cid/schema', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    return asUser(uid, async c => { await mustEdit(c, cid); return readSchema(c, cid); });
  });

  app.post('/api/c/:cid/schema/systems', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({ name: NoCode(60).default('Huvudsystem'), manufacturer: NoCode(40).optional(), system_number: SysNr }).parse(req.body);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const id = crypto.randomUUID();
      await c.query('insert into lock_systems (id, customer_id, name, manufacturer, system_number) values ($1,$2,$3,$4,$5)', [id, cid, b.name, b.manufacturer ?? null, b.system_number]);
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'system' } });
      return { id };
    });
  });

  app.post('/api/c/:cid/schema/cylinders', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({ system_id: Uuid, designation: Desig, location: NoCode(60) }).parse(req.body);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const id = crypto.randomUUID();
      const r = await c.query('insert into cylinders (id, customer_id, system_id, designation, location) select $1,$2,$3,$4,$5 where exists (select 1 from lock_systems where id = $3 and customer_id = $2)',
        [id, cid, b.system_id, b.designation, b.location]).catch(e => dup(e, `Dörren ${b.designation}`));
      if (!r.rowCount) throw new BadInput('Låssystemet finns inte.');
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'cylinder' } });
      return { id };
    });
  });

  app.patch('/api/c/:cid/schema/cylinders/:id', async req => {
    const uid = await requireUser(req);
    const { cid, id } = P.extend({ id: Uuid }).parse(req.params);
    const b = z.object({ location: NoCode(60) }).parse(req.body);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const r = await c.query('update cylinders set location = $3 where id = $1 and customer_id = $2', [id, cid, b.location]);
      if (!r.rowCount) throw new BadInput('Dörren finns inte.');
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'cylinder' } });
      return { ok: true };
    });
  });

  app.delete('/api/c/:cid/schema/cylinders/:id', async req => {
    const uid = await requireUser(req);
    const { cid, id } = P.extend({ id: Uuid }).parse(req.params);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const r = await c.query('delete from cylinders where id = $1 and customer_id = $2', [id, cid]);
      if (!r.rowCount) throw new BadInput('Dörren finns inte.');
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'cylinder', removed: true } });
      return { ok: true };
    });
  });

  const KeyBody = z.object({
    designation: Desig, name: NoCode(60), apartment_unit: Unit.optional(),
    resident_orderable: z.boolean().default(false), cylinder_ids: z.array(Uuid).max(500).default([]),
  });
  async function setDoors(c: Db, cid: string, kid: string, sid: string, ids: string[]) {
    await c.query('delete from key_cylinders where key_id = $1', [kid]);
    for (const cy of new Set(ids)) {
      const x = await c.query(`insert into key_cylinders (key_id, cylinder_id, customer_id) select $1,$2,$3 where exists (select 1 from cylinders where id = $2 and system_id = $4 and customer_id = $3)`, [kid, cy, cid, sid]);
      if (!x.rowCount) throw new BadInput('Dörren finns inte i låssystemet.');
    }
  }

  app.post('/api/c/:cid/schema/keys', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = KeyBody.extend({ system_id: Uuid }).parse(req.body);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const id = crypto.randomUUID();
      const r = await c.query(`insert into keys (id, customer_id, system_id, designation, name, apartment_unit, resident_orderable)
        select $1,$2,$3,$4,$5,$6,$7 where exists (select 1 from lock_systems where id = $3 and customer_id = $2)`,
        [id, cid, b.system_id, b.designation, b.name, b.apartment_unit || null, b.resident_orderable]).catch(e => dup(e, `Nyckeln ${b.designation}`));
      if (!r.rowCount) throw new BadInput('Låssystemet finns inte.');
      await setDoors(c, cid, id, b.system_id, b.cylinder_ids);
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'key' } });
      return { id };
    });
  });

  app.patch('/api/c/:cid/schema/keys/:id', async req => {
    const uid = await requireUser(req);
    const { cid, id } = P.extend({ id: Uuid }).parse(req.params);
    const b = KeyBody.omit({ designation: true }).parse(req.body);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const k = (await c.query('update keys set name = $3, apartment_unit = $4, resident_orderable = $5 where id = $1 and customer_id = $2 returning system_id',
        [id, cid, b.name, b.apartment_unit || null, b.resident_orderable])).rows[0];
      if (!k) throw new BadInput('Nyckeln finns inte.');
      await setDoors(c, cid, id, k.system_id, b.cylinder_ids);
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'key' } });
      return { ok: true };
    });
  });

  app.delete('/api/c/:cid/schema/keys/:id', async req => {
    const uid = await requireUser(req);
    const { cid, id } = P.extend({ id: Uuid }).parse(req.params);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      const r = await c.query('delete from keys where id = $1 and customer_id = $2', [id, cid]);
      if (!r.rowCount) throw new BadInput('Nyckeln används redan och kan inte tas bort. Ändra den i stället.');
      await seclog(c, uid, 'schema_changed', { customer: cid, target: id, detail: { what: 'key', removed: true } });
      return { ok: true };
    });
  });

  // Klistra in ett helt schema. Appen visar först exakt vad som sparas; servern kontrollerar allt igen.
  // Finns märkningen redan uppdateras namnet. Inget sparas om något är fel.
  app.post('/api/c/:cid/schema/import', async req => {
    const uid = await requireUser(req);
    const { cid } = P.parse(req.params);
    const b = z.object({
      system_id: Uuid,
      doors: z.array(z.object({ designation: Desig, location: NoCode(60) })).max(500),
      keys: z.array(z.object({ designation: Desig, name: NoCode(60), apartment_unit: Unit.optional(), resident_orderable: z.boolean().optional(),
        doors: z.array(Desig).max(500).default([]) })).max(500),
    }).parse(req.body);
    return asUser(uid, async c => {
      await mustEdit(c, cid);
      if (!(await c.query('select 1 from lock_systems where id = $1 and customer_id = $2', [b.system_id, cid])).rowCount) throw new BadInput('Låssystemet finns inte.');
      let newDoors = 0, newKeys = 0;
      for (const d of b.doors) {
        const r = await c.query(`insert into cylinders (customer_id, system_id, designation, location) values ($1,$2,$3,$4)
          on conflict (system_id, designation) do update set location = excluded.location returning (xmax = 0) ins`, [cid, b.system_id, d.designation, d.location]);
        if (r.rows[0].ins) newDoors++;
      }
      const cyl = new Map<string, string>((await c.query('select id, designation from cylinders where system_id = $1', [b.system_id])).rows.map(r => [r.designation.toUpperCase(), r.id]));
      for (const k of b.keys) {
        // Det som inte står i inklistringen (lägenhet, om boende får beställa) behålls som det var.
        const r = (await c.query(`insert into keys (customer_id, system_id, designation, name, apartment_unit, resident_orderable) values ($1,$2,$3,$4,$5,coalesce($6::boolean, false))
          on conflict (system_id, designation) do update set name = excluded.name,
            apartment_unit = coalesce($5, keys.apartment_unit), resident_orderable = coalesce($6::boolean, keys.resident_orderable)
          returning id, (xmax = 0) ins`, [cid, b.system_id, k.designation, k.name, k.apartment_unit || null, k.resident_orderable ?? null])).rows[0];
        if (r.ins) newKeys++;
        if (!k.doors.length) continue; // utan dörrar i inklistringen behålls de som redan finns
        const ids = k.doors.map(d => { const id = cyl.get(d.toUpperCase()); if (!id) throw new BadInput(`Nyckel ${k.designation}: dörren ${d} finns inte.`); return id; });
        await setDoors(c, cid, r.id, b.system_id, ids);
      }
      await seclog(c, uid, 'schema_changed', { customer: cid, target: b.system_id, detail: { what: 'import', doors: b.doors.length, keys: b.keys.length } });
      return { doors: b.doors.length, keys: b.keys.length, new_doors: newDoors, new_keys: newKeys };
    });
  });
}
