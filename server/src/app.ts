import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import { ZodError } from 'zod';
import { authRoutes, loadSession } from './auth.js';
import { asUser, asSystem } from './db.js';
import { residentRoutes } from './routes/resident.js';
import { adminRoutes, stockRoutes } from './routes/admin.js';
import { locksmithRoutes } from './routes/locksmith.js';
import { ownerRoutes } from './routes/owner.js';
import { schemaRoutes } from './routes/schema.js';
import { demoRoutes, BACK } from './routes/demo.js';
import { isGatePost } from './gate.js';

export class Forbidden extends Error {}
export class BadInput extends Error {}

/** Kräver inloggning, och tvåfaktor för dem som måste ha det. Returnerar användarens id. */
export async function requireUser(req: FastifyRequest): Promise<string> {
  const s = await loadSession(req);
  if (!s) throw Object.assign(new Error('Logga in.'), { statusCode: 401 });
  if (!s.mfaOk) throw Object.assign(new Error('Tvåfaktor krävs.'), { statusCode: 401 });
  // Blev en boende administratör räcker inte längre inloggningen med e-postkod.
  if (s.needsMfa && !s.viaTotp) throw Object.assign(new Error('Tvåfaktor krävs.'), { statusCode: 401 });
  return s.userId;
}

export function buildApp() {
  // Loggen skriver aldrig ut förfrågningarnas innehåll, bara metod, adress och svarskod.
  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : {
      serializers: { req: r => ({ method: r.method, url: r.url.replace(/\/[0-9a-f-]{36}/g, '/:id') }), res: r => ({ statusCode: r.statusCode }) },
    },
    bodyLimit: 512 * 1024,
    trustProxy: true,
  });
  app.register(cookie);

  // Skydd mot förfalskade anrop från andra webbplatser: alla ändringar måste ha vår egen rubrik.
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-nu'] !== '1' && !isGatePost(req)) {
      return reply.code(403).send({ error: 'Otillåtet anrop.' });
    }
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    reply.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  });

  app.setErrorHandler((err: any, _req, reply) => {
    if (process.env.NU_DEBUG && err instanceof ZodError) console.error('ZOD', JSON.stringify(err.issues));
    if (err instanceof ZodError) {
      // Våra egna svenska förklaringar visas; zods engelska standardtexter aldrig.
      const own = err.issues.map(i => i.message).find(m => /^(Skriv|Bara|Märkningen|Systemnumret)/.test(m));
      return reply.code(400).send({ error: own ?? 'Uppgifterna är inte rätt ifyllda.' });
    }
    if (err instanceof Forbidden) return reply.code(403).send({ error: 'Det här får du inte göra.' });
    if (err instanceof BadInput) return reply.code(400).send({ error: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    // Databasen sa nej (radnivåskydd eller regel). Visa inga detaljer.
    if (process.env.NU_DEBUG) console.error('DBG', err.code, err.message);
    if (err.code === '42501') return reply.code(403).send({ error: 'Det här får du inte göra.' });
    if (err.code === 'P0001' || err.code === '23514') return reply.code(400).send({ error: 'Det gick inte. Kontrollera uppgifterna.' });
    if (err.code === '23505') return reply.code(409).send({ error: 'Det finns redan.' });
    app.log.error({ code: err.code, msg: err.message?.slice(0, 200) });
    return reply.code(500).send({ error: 'Något gick fel. Försök igen.' });
  });

  authRoutes(app);
  // För drift: svarar bara om servern och databasen fungerar. Innehåller inga uppgifter.
  app.get('/api/health', async () => { await asSystem(c => c.query('select 1')); return { ok: true }; });

  app.get('/api/me', async req => {
    const uid = await requireUser(req);
    return asUser(uid, async c => {
      const u = (await c.query('select id, name, email, is_owner, locksmith_id from users where id = $1', [uid])).rows[0];
      const m = (await c.query(
        `select m.customer_id, c.name customer_name, c.type, m.role, m.unit, (c.locksmith_id is null) as own_locksmith
           from memberships m join customers c on c.id = m.customer_id where m.user_id = $1 order by c.name`, [uid])).rows;
      const ls = u.locksmith_id ? (await c.query('select id, name from locksmiths where id = $1', [u.locksmith_id])).rows[0] : null;
      return { id: u.id, name: u.name, email: u.email, owner: u.is_owner, locksmith: ls, memberships: m, demo: !!req.cookies[BACK] && !u.is_owner };
    });
  });
  residentRoutes(app);
  adminRoutes(app);
  stockRoutes(app);
  locksmithRoutes(app);
  ownerRoutes(app);
  schemaRoutes(app);
  demoRoutes(app);
  return app;
}
