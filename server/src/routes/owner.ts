import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, BadInput } from '../app.js';
import { asUser } from '../db.js';
import { Uuid, FullName, mustBeOwner } from '../common.js';
import { seclog } from '../seclog.js';
import { createInvite } from '../auth.js';
import { readFile, unlink } from 'node:fs/promises';

// Säkerhetsnycklar som installationen lämnar åt ägaren att spara (backupnyckel och DATA_KEY).
// Visas bara för ägaren med tvåfaktor, och raderas från servern när ägaren har sparat dem.
const keysFile = () => process.env.KEYS_TO_SAVE_FILE ?? '/var/lib/nyckeluppgifter/spara-nycklar.txt';

const Email = z.string().trim().toLowerCase().email().max(120);
const Text = (max: number) => z.string().trim().min(1).max(max).refine(s => !/[0-9]{5,}/.test(s), 'Skriv aldrig koder');

// Ägaren skapar kunder och låssmedskonton och lägger in låsscheman för hand.
// Ägaren ser inte vem som har vilken nyckel eller kvittenser.
export function ownerRoutes(app: FastifyInstance) {
  app.get('/api/owner/keys-to-save', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      await mustBeOwner(c);
      const text = await readFile(keysFile(), 'utf8').catch(() => null);
      if (text) await seclog(c, uid, 'keys_viewed');
      return { text };
    });
  });
  app.post('/api/owner/keys-to-save/done', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      await mustBeOwner(c);
      await unlink(keysFile()).catch(() => {});
      await seclog(c, uid, 'keys_saved');
      return { ok: true };
    });
  });

  app.get('/api/owner/overview', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      await mustBeOwner(c);
      const customers = (await c.query(`select cu.id, cu.name, cu.type, cu.locksmith_id, l.name locksmith_name, cu.own_locksmith_email
        from customers cu left join locksmiths l on l.id = cu.locksmith_id order by cu.name`)).rows;
      const locksmiths = (await c.query('select id, name, email from locksmiths order by name')).rows;
      return { customers, locksmiths };
    });
  });

  app.post('/api/owner/locksmiths', async req => {
    const uid = await requireUser(req);
    const b = z.object({ name: Text(80), email: Email, phone: z.string().regex(/^[0-9 +()-]{0,20}$/).optional() }).parse(req.body);
    return asUser(uid, async c => {
      await mustBeOwner(c);
      const id = crypto.randomUUID();
      await c.query('insert into locksmiths (id, name, email, phone) values ($1,$2,$3,$4)', [id, b.name, b.email, b.phone ?? null]);
      await seclog(c, uid, 'locksmith_created', { target: id });
      return { id };
    });
  });

  async function newAccount(uid: string, b: { name: string; email: string }, opts: { locksmith?: string; customer?: string; title?: string }) {
    const id = crypto.randomUUID();
    await asUser(uid, async c => {
      await mustBeOwner(c);
      await c.query('insert into users (id, email, name, locksmith_id) values ($1,$2,$3,$4)', [id, b.email, b.name, opts.locksmith ?? null])
        .catch(e => { if (e.code === '23505') throw new BadInput('E-postadressen används redan.'); throw e; });
      if (opts.customer) await c.query(`insert into memberships (customer_id, user_id, role, title) values ($1,$2,'admin',$3)`, [opts.customer, id, opts.title ?? null]);
      await seclog(c, uid, 'account_created', { customer: opts.customer, target: id, detail: { role: opts.locksmith ? 'locksmith' : 'admin' } });
      await seclog(c, uid, 'role_granted', { customer: opts.customer, target: id, detail: { role: opts.locksmith ? 'locksmith' : 'admin' } });
    });
    await createInvite(id, b.email);
    return { id };
  }

  app.post('/api/owner/locksmiths/:lid/users', async req => {
    const uid = await requireUser(req);
    const { lid } = z.object({ lid: Uuid }).parse(req.params);
    const b = z.object({ name: FullName, email: Email }).parse(req.body);
    return newAccount(uid, b, { locksmith: lid });
  });

  app.post('/api/owner/customers', async req => {
    const uid = await requireUser(req);
    const b = z.object({
      name: Text(80), type: z.enum(['brf', 'foretag', 'annat']), address: Text(120).optional(),
      locksmith_id: Uuid.nullable().default(null),
      own_locksmith_name: Text(80).optional(), own_locksmith_email: Email.optional(),
    }).parse(req.body);
    if (!b.locksmith_id && !b.own_locksmith_email) throw new BadInput('Välj en ansluten låssmed eller skriv in kundens egen låssmeds e-post.');
    return asUser(uid, async c => {
      await mustBeOwner(c);
      const id = crypto.randomUUID();
      await c.query(`insert into customers (id, name, type, address, locksmith_id, own_locksmith_name, own_locksmith_email) values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, b.name, b.type, b.address ?? null, b.locksmith_id, b.own_locksmith_name ?? null, b.own_locksmith_email ?? null]);
      await seclog(c, uid, 'customer_created', { customer: id });
      return { id };
    });
  });

  app.post('/api/owner/customers/:cid/admins', async req => {
    const uid = await requireUser(req);
    const { cid } = z.object({ cid: Uuid }).parse(req.params);
    const b = z.object({ name: FullName, email: Email, title: Text(40).optional() }).parse(req.body);
    return newAccount(uid, b, { customer: cid, title: b.title });
  });

  // Låsschemat läggs in via /api/c/:cid/schema (routes/schema.ts), som ägaren, låssmeden och ibland kunden delar.

  app.get('/api/owner/security-log', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      await mustBeOwner(c);
      return (await c.query(`select l.at, l.event, u.name actor, cu.name customer, l.detail from security_log l
        left join users u on u.id = l.actor_user_id left join customers cu on cu.id = l.customer_id order by l.id desc limit 300`)).rows;
    });
  });
}
