import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hash, verify } from '@node-rs/argon2';
import { newSecret, checkTotp, totpUri } from './totp.js';
import { z } from 'zod';
import { asAuth, type Db } from './db.js';
import { encrypt, decrypt, token, sha256, sixDigits, safeEq } from './crypto.js';
import { seclog } from './seclog.js';
import { sendMail } from './mail.js';
import { config } from './config.js';

export const COOKIE = 'nu_session';
const SESSION_DAYS_STRICT = 1;   // administratörer, låssmeder, ägaren
const SESSION_DAYS_RESIDENT = 90; // boende slipper logga in hela tiden
// En riktig hash att jämföra mot när kontot inte finns, så att svaret tar lika lång tid.
let dummy: Promise<string> | null = null;
const dummyHash = () => (dummy ??= hash('ingen-anvandare-' + token()));

export type Sess = { userId: string; mfaOk: boolean; viaTotp: boolean; needsMfa: boolean };

/** Tvåfaktor krävs för ägaren, låssmeder och alla som är administratör hos någon kund. */
export async function needsMfa(c: Db, uid: string): Promise<boolean> {
  return (await c.query('select app.needs_mfa($1) s', [uid])).rows[0].s;
}

async function tooMany(c: Db, key: string, max: number) {
  await c.query(`delete from login_attempts where at < now() - interval '1 day'`);
  const r = await c.query(`select count(*)::int n from login_attempts where key = $1 and at > now() - interval '15 minutes'`, [key]);
  return r.rows[0].n >= max;
}
const fail = (c: Db, key: string) => c.query('insert into login_attempts (key) values ($1)', [key]);

async function newSession(c: Db, reply: FastifyReply, uid: string, mfaOk: boolean, strict: boolean) {
  const t = token();
  const days = strict ? SESSION_DAYS_STRICT : SESSION_DAYS_RESIDENT;
  await c.query(`insert into sessions (token_hash, user_id, mfa_ok, via_totp, expires_at) values ($1,$2,$3,$4, now() + make_interval(days => $5))`,
    [sha256(t), uid, mfaOk, mfaOk && strict, days]);
  reply.setCookie(COOKIE, t, { path: '/', httpOnly: true, secure: true, sameSite: 'strict', maxAge: days * 86400 });
}

export async function loadSession(req: FastifyRequest): Promise<Sess | null> {
  const t = req.cookies[COOKIE];
  if (!t) return null;
  return asAuth(async c => {
    const r = await c.query(
      `update sessions s set last_seen = now() from users u
        where s.token_hash = $1 and s.expires_at > now() and u.id = s.user_id and u.active
        returning s.user_id, s.mfa_ok, s.via_totp`, [sha256(t)]);
    if (!r.rows[0]) return null;
    const strict = await needsMfa(c, r.rows[0].user_id);
    return { userId: r.rows[0].user_id, mfaOk: r.rows[0].mfa_ok, viaTotp: r.rows[0].via_totp, needsMfa: strict };
  });
}

const Email = z.string().trim().toLowerCase().email().max(120);
const ip = (req: FastifyRequest) => sha256('ip:' + req.ip).slice(0, 16); // ip sparas bara som hash

export function authRoutes(app: FastifyInstance) {
  // 1. Lösenord (administratörer, låssmeder, ägaren). Följs alltid av en engångskod.
  app.post('/api/login/password', async (req, reply) => {
    const b = z.object({ email: Email, password: z.string().min(1).max(200) }).parse(req.body);
    return asAuth(async c => {
      if (await tooMany(c, 'e:' + b.email, 8) || await tooMany(c, 'i:' + ip(req), 40)) {
        await seclog(c, null, 'login_locked', { detail: { ip: ip(req) } });
        return reply.code(429).send({ error: 'För många försök. Vänta en kvart och försök igen.' });
      }
      const u = (await c.query('select id, password_hash, totp_enabled from users where lower(email) = $1 and active', [b.email])).rows[0];
      const ok = await verify(u?.password_hash ?? await dummyHash(), b.password).catch(() => false);
      if (!u || !u.password_hash || !ok) {
        await fail(c, 'e:' + b.email); await fail(c, 'i:' + ip(req));
        await seclog(c, u?.id ?? null, 'login_failed', { detail: { step: 'password', ip: ip(req) } });
        return reply.code(401).send({ error: 'Fel e-post eller lösenord.' });
      }
      const strict = await needsMfa(c, u.id);
      await newSession(c, reply, u.id, false, strict);
      return { next: u.totp_enabled ? 'totp' : 'totp_setup' };
    });
  });

  // 2a. Första gången: skapa tvåfaktor.
  app.post('/api/totp/setup', async (req, reply) => {
    const s = await loadSession(req);
    if (!s) return reply.code(401).send({ error: 'Logga in först.' });
    return asAuth(async c => {
      const u = (await c.query('select email, totp_enabled from users where id = $1', [s.userId])).rows[0];
      if (u.totp_enabled) return reply.code(409).send({ error: 'Tvåfaktor är redan på.' });
      const secret = newSecret();
      await c.query('update users set totp_secret_enc = $1 where id = $2', [encrypt(secret), s.userId]);
      return { secret, otpauth: totpUri(u.email, secret) };
    });
  });

  // 2b. Engångskod från appen. Slår på tvåfaktor första gången.
  app.post('/api/login/totp', async (req, reply) => {
    const b = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const t = req.cookies[COOKIE];
    const s = await loadSession(req);
    if (!s || !t) return reply.code(401).send({ error: 'Logga in först.' });
    return asAuth(async c => {
      if (await tooMany(c, 't:' + s.userId, 6)) return reply.code(429).send({ error: 'För många försök. Vänta en kvart.' });
      const u = (await c.query('select totp_secret_enc, totp_enabled from users where id = $1', [s.userId])).rows[0];
      if (!u.totp_secret_enc || !checkTotp(b.code, decrypt(u.totp_secret_enc).toString())) {
        await fail(c, 't:' + s.userId);
        await seclog(c, s.userId, 'login_failed', { detail: { step: 'totp', ip: ip(req) } });
        return reply.code(401).send({ error: 'Koden stämmer inte. Prova nästa kod i appen.' });
      }
      if (!u.totp_enabled) {
        await c.query('update users set totp_enabled = true where id = $1', [s.userId]);
        await seclog(c, s.userId, 'totp_enabled');
      }
      // Ny session efter tvåfaktor, den gamla tas bort.
      await c.query('delete from sessions where token_hash = $1', [sha256(t)]);
      await c.query('update users set last_login = now() where id = $1', [s.userId]);
      await newSession(c, reply, s.userId, true, true);
      await seclog(c, s.userId, 'login_ok', { detail: { method: 'password+totp', ip: ip(req) } });
      return { ok: true };
    });
  });

  // Boende: kod via e-post. Svarar alltid likadant, så att ingen kan ta reda på vilka som finns.
  app.post('/api/login/code/request', async (req, reply) => {
    const b = z.object({ email: Email }).parse(req.body);
    await asAuth(async c => {
      if (await tooMany(c, 'c:' + b.email, 5) || await tooMany(c, 'i:' + ip(req), 40)) return;
      await fail(c, 'c:' + b.email);
      const u = (await c.query('select id from users where lower(email) = $1 and active', [b.email])).rows[0];
      if (!u || await needsMfa(c, u.id)) return; // administratörer måste använda lösenord + tvåfaktor
      const code = sixDigits();
      await c.query(`update login_codes set used_at = now() where user_id = $1 and purpose = 'login' and used_at is null`, [u.id]);
      await c.query(`insert into login_codes (user_id, purpose, code_hash, expires_at) values ($1,'login',$2, now() + interval '10 minutes')`,
        [u.id, sha256(u.id + ':' + code)]);
      await seclog(c, u.id, 'code_sent');
      await sendMail({ to: b.email, subject: 'Din kod till Nyckeluppgifter', text: `Din kod är ${code}\n\nDen gäller i 10 minuter. Har du inte bett om en kod kan du strunta i det här mejlet.\n` });
    });
    return reply.send({ ok: true });
  });

  app.post('/api/login/code/verify', async (req, reply) => {
    const b = z.object({ email: Email, code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    return asAuth(async c => {
      const u = (await c.query('select id from users where lower(email) = $1 and active', [b.email])).rows[0];
      const lc = u && (await c.query(
        `select id, code_hash, attempts from login_codes where user_id = $1 and purpose = 'login' and used_at is null and expires_at > now()
          order by expires_at desc limit 1`, [u.id])).rows[0];
      if (!u || !lc || lc.attempts >= 5 || await needsMfa(c, u.id)) {
        await seclog(c, u?.id ?? null, 'login_failed', { detail: { step: 'email_code', ip: ip(req) } });
        return reply.code(401).send({ error: 'Koden stämmer inte eller är för gammal. Be om en ny.' });
      }
      if (!safeEq(lc.code_hash, sha256(u.id + ':' + b.code))) {
        await c.query('update login_codes set attempts = attempts + 1 where id = $1', [lc.id]);
        await seclog(c, u.id, 'login_failed', { detail: { step: 'email_code', ip: ip(req) } });
        return reply.code(401).send({ error: 'Koden stämmer inte eller är för gammal. Be om en ny.' });
      }
      await c.query('update login_codes set used_at = now() where id = $1', [lc.id]);
      await c.query('update users set last_login = now() where id = $1', [u.id]);
      await newSession(c, reply, u.id, true, false);
      await seclog(c, u.id, 'login_ok', { detail: { method: 'email_code', ip: ip(req) } });
      return { ok: true };
    });
  });

  // Inbjudan: den nya administratören eller låssmeden väljer själv sitt lösenord.
  app.post('/api/invite/accept', async (req, reply) => {
    const b = z.object({ token: z.string().min(20).max(100), password: z.string().min(12).max(200) }).parse(req.body);
    return asAuth(async c => {
      const lc = (await c.query(`select id, user_id from login_codes where purpose = 'invite' and code_hash = $1 and used_at is null and expires_at > now()`,
        [sha256(b.token)])).rows[0];
      if (!lc) return reply.code(400).send({ error: 'Länken är för gammal eller redan använd.' });
      await c.query('update login_codes set used_at = now() where id = $1', [lc.id]);
      await c.query('update users set password_hash = $1, totp_enabled = false, totp_secret_enc = null where id = $2',
        [await hash(b.password), lc.user_id]);
      await c.query('delete from sessions where user_id = $1', [lc.user_id]);
      await newSession(c, reply, lc.user_id, false, true);
      return { next: 'totp_setup' };
    });
  });

  app.post('/api/logout', async (req, reply) => {
    const t = req.cookies[COOKIE];
    if (t) await asAuth(async c => {
      const r = await c.query('delete from sessions where token_hash = $1 returning user_id', [sha256(t)]);
      if (r.rows[0]) await seclog(c, r.rows[0].user_id, 'logout');
    });
    // Loggar man ut i demoläget loggas även ägarens undanlagda inloggning ut.
    const back = req.cookies.nu_owner_back;
    if (back) await asAuth(c => c.query('delete from sessions where token_hash = $1', [sha256(back)]));
    reply.clearCookie(COOKIE, { path: '/' });
    reply.clearCookie('nu_owner_back', { path: '/' });
    return { ok: true };
  });
}

/** Skapar en inbjudningslänk (för administratörer och låssmeder). Giltig i 3 dagar. */
export async function createInvite(userId: string, email: string) {
  const t = token();
  await asAuth(async c => {
    await c.query(`insert into login_codes (user_id, purpose, code_hash, expires_at) values ($1,'invite',$2, now() + interval '3 days')`, [userId, sha256(t)]);
  });
  try {
    await sendMail({ to: email, subject: 'Välkommen till Nyckeluppgifter',
      text: `Du har fått ett konto i Nyckeluppgifter.\n\nVälj ditt lösenord här (länken gäller i 3 dagar):\n${config.publicUrl()}/#/inbjudan/${t}\n` });
  } catch (e) {
    // Gick mejlet inte iväg ska länken inte heller gälla.
    await asAuth(c => c.query(`delete from login_codes where purpose = 'invite' and code_hash = $1`, [sha256(t)]));
    throw e;
  }
  return t;
}
