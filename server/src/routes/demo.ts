import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireUser, Forbidden, BadInput } from '../app.js';
import { asAuth, asUser } from '../db.js';
import { Uuid, mustBeOwner } from '../common.js';
import { COOKIE, loadSession } from '../auth.js';
import { token, sha256 } from '../crypto.js';
import { seclog } from '../seclog.js';
import { config } from '../config.js';

// Demoläget: ägaren visar appen som boende, styrelse eller låssmed, utan att logga ut.
//  * Bara på testservern (config.demoMode), bara för ägaren inloggad med tvåfaktor.
//  * Bara testkonton (users.is_demo) vars alla kunder också är testkunder. Riktiga konton går aldrig.
//  * Ägarens egen inloggning läggs undan i en egen kaka och tas fram igen med "Tillbaka till ägaren".
//    Ingen ny ägarinloggning skapas, så den som bara har demokakan kan aldrig bli ägare.
//  * Varje byte loggas i säkerhetsloggen.
export const BACK = 'nu_owner_back';
const cookieOpts = { path: '/', httpOnly: true, secure: true, sameSite: 'strict' as const };

async function ownerTokenOk(t: string | undefined) {
  if (!t) return null;
  return asAuth(async c => (await c.query(
    `select s.user_id from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and s.mfa_ok and s.via_totp and u.is_owner and u.active`, [sha256(t)])).rows[0]?.user_id ?? null);
}

export function demoRoutes(app: FastifyInstance) {
  app.get('/api/owner/demo', async req => {
    const uid = await requireUser(req);
    if (!config.demoMode()) return { enabled: false, targets: [] };
    return asUser(uid, async c => {
      await mustBeOwner(c);
      const t = (await c.query(
        `select u.id, u.name, u.locksmith_id, l.name ls_name,
                (select json_agg(json_build_object('customer', cu.name, 'role', m.role) order by cu.name) from memberships m join customers cu on cu.id = m.customer_id where m.user_id = u.id) roles
           from users u left join locksmiths l on l.id = u.locksmith_id
          where app.is_demo_user(u.id) and (u.locksmith_id is not null or exists (select 1 from memberships m where m.user_id = u.id))
          order by u.name`)).rows;
      return { enabled: true, targets: t };
    });
  });

  app.post('/api/owner/demo/switch', async (req: FastifyRequest, reply: FastifyReply) => {
    const uid = await requireUser(req);
    if (!config.demoMode()) throw new Forbidden();
    const { user_id } = z.object({ user_id: Uuid }).parse(req.body);
    const s = await loadSession(req);
    if (!s?.viaTotp) throw new Forbidden();
    await asUser(uid, async c => {
      await mustBeOwner(c);
      if (!(await c.query('select app.is_demo_user($1) ok', [user_id])).rows[0].ok) throw new BadInput('Bara testkonton kan visas i demoläget.');
      await seclog(c, uid, 'demo_switch', { target: user_id });
    });
    // Ägarens inloggning läggs undan (eller ligger redan undan om man byter mellan testkonton).
    const ownerTok = req.cookies[BACK] && await ownerTokenOk(req.cookies[BACK]) ? req.cookies[BACK]! : req.cookies[COOKIE]!;
    const t = token();
    await asAuth(async c => {
      // Den tidigare demoinloggningen tas bort. Ägarens egen tas aldrig bort här.
      if (req.cookies[BACK] && req.cookies[COOKIE]) await c.query('delete from sessions where token_hash = $1 and user_id <> $2', [sha256(req.cookies[COOKIE]), uid]);
      await c.query(`insert into sessions (token_hash, user_id, mfa_ok, via_totp, expires_at) values ($1,$2,true,true, now() + interval '2 hours')`, [sha256(t), user_id]);
    });
    reply.setCookie(BACK, ownerTok, { ...cookieOpts, maxAge: 86400 });
    reply.setCookie(COOKIE, t, { ...cookieOpts, maxAge: 7200 });
    return { ok: true };
  });

  // Tillbaka till ägaren. Kräver ägarens undanlagda inloggning; demoinloggningen tas bort.
  app.post('/api/demo/back', async (req, reply) => {
    const back = req.cookies[BACK];
    const owner = await ownerTokenOk(back);
    if (!owner) { reply.clearCookie(BACK, { path: '/' }); throw Object.assign(new Error('Logga in igen.'), { statusCode: 401 }); }
    const cur = req.cookies[COOKIE];
    await asAuth(async c => {
      if (cur && cur !== back) await c.query('delete from sessions where token_hash = $1 and user_id <> $2', [sha256(cur), owner]);
      await seclog(c, owner, 'demo_switch', { detail: { back: true } });
    });
    reply.setCookie(COOKIE, back!, { ...cookieOpts, maxAge: 86400 });
    reply.clearCookie(BACK, { path: '/' });
    return { ok: true };
  });
}
