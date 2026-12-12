import pg from 'pg';
import { hash } from '@node-rs/argon2';
import { buildApp } from '../src/app.js';
import { encrypt } from '../src/crypto.js';
import { newSecret, totpAt } from '../src/totp.js';
import { devOutbox } from '../src/mail.js';

export const owner = () => new pg.Client({ connectionString: 'postgres://nu_owner:ownerdev@localhost:5433/nu_test' });
export const PW = 'testlosenord-123';
export type Who = { id: string; email: string; totp?: string; cookie?: string };

/** Påhittad testdata. Inga riktiga personer eller låsscheman. */
export async function seed() {
  const c = owner(); await c.connect();
  await c.query('truncate locksmiths, users, customers, security_log, login_attempts cascade');
  const ph = await hash(PW);
  const q = async (sql: string, p: any[] = []) => (await c.query(sql, p)).rows[0];
  const mkUser = async (email: string, name: string, opts: { owner?: boolean; ls?: string; strict?: boolean } = {}): Promise<Who> => {
    const secret = opts.strict ? newSecret() : undefined;
    const u = await q(`insert into users (email, name, is_owner, locksmith_id, password_hash, totp_secret_enc, totp_enabled) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [email, name, !!opts.owner, opts.ls ?? null, opts.strict ? ph : null, secret ? encrypt(secret) : null, !!secret]);
    return { id: u.id, email, totp: secret };
  };
  const L1 = (await q(`insert into locksmiths (name, email) values ('Exempel Lås AB','order@exempellas.example') returning id`)).id;
  const L2 = (await q(`insert into locksmiths (name, email) values ('Annan Lås AB','order@annanlas.example') returning id`)).id;
  const A = (await q(`insert into customers (name, type, locksmith_id) values ('Brf Lindgården','brf',$1) returning id`, [L1])).id;
  const B = (await q(`insert into customers (name, type, locksmith_id) values ('Nordlund Bygg AB','foretag',$1) returning id`, [L2])).id;
  const C = (await q(`insert into customers (name, type, own_locksmith_name, own_locksmith_email) values ('Brf Björken','brf','Egen Lås','egen@egenlas.example') returning id`)).id;
  const u = {
    owner: await mkUser('agare@example.se', 'Ägare Testsson', { owner: true, strict: true }),
    ls1: await mkUser('ls1@exempellas.example', 'Jonas Ström', { ls: L1, strict: true }),
    ls2: await mkUser('ls2@annanlas.example', 'Sara Holm', { ls: L2, strict: true }),
    aA: await mkUser('anna@lindgarden.example', 'Anna Berg', { strict: true }),
    bA: await mkUser('sofia@nordlund.example', 'Sofia Nordlund', { strict: true }),
    cA: await mkUser('cecilia@bjorken.example', 'Cecilia Ek', { strict: true }),
    r1: await mkUser('erik@example.se', 'Erik Sjö'),
    r2: await mkUser('maria@example.se', 'Maria Lind'),
    rB: await mkUser('ali@nordlund.example', 'Ali Karimi'),
    rC: await mkUser('bo@bjorken.example', 'Bo Ström'),
  };
  const mem = (cid: string, w: Who, role: string, unit: string | null = null) =>
    c.query('insert into memberships (customer_id, user_id, role, unit) values ($1,$2,$3,$4)', [cid, w.id, role, unit]);
  await mem(A, u.aA, 'admin'); await mem(A, u.r1, 'resident', '1101'); await mem(A, u.r2, 'resident', '1102');
  await mem(B, u.bA, 'admin'); await mem(B, u.rB, 'resident', 'Lager');
  await mem(C, u.cA, 'admin'); await mem(C, u.rC, 'resident', '1001');
  const sys = async (cid: string, nr: string) => (await q(`insert into lock_systems (customer_id, name, manufacturer, system_number) values ($1,'Huvudsystem','ASSA',$2) returning id`, [cid, nr])).id;
  const sA = await sys(A, 'DEMO-4471'), sB = await sys(B, 'DEMO-7730'), sC = await sys(C, 'DEMO-6620');
  const key = async (cid: string, s: string, d: string, name: string, orderable: boolean, apt: string | null = null) =>
    (await q(`insert into keys (customer_id, system_id, designation, name, resident_orderable, apartment_unit) values ($1,$2,$3,$4,$5,$6) returning id`, [cid, s, d, name, orderable, apt])).id;
  const k = {
    H: await key(A, sA, 'H', 'Portnyckel', true), L1101: await key(A, sA, 'L11', 'Lägenhet 1101', true, '1101'),
    L1102: await key(A, sA, 'L12', 'Lägenhet 1102', true, '1102'), FS: await key(A, sA, 'FS', 'Fastighetsskötare', false),
    BK: await key(B, sB, 'KN', 'Kontor', true), CH: await key(C, sC, 'H', 'Portnyckel', true),
  };
  const cyl = (await q(`insert into cylinders (customer_id, system_id, designation, location) values ($1,$2,'E4','Entré Lindvägen 4') returning id`, [A, sA])).id;
  await c.query('insert into key_cylinders (key_id, cylinder_id, customer_id) values ($1,$2,$3),($4,$2,$3)', [k.H, cyl, A, k.FS]);
  const copy = async (cid: string, kid: string, serial: number, status: string, w?: Who, name?: string, unit?: string) =>
    (await q(`insert into key_copies (customer_id, key_id, serial, status, holder_user_id, holder_name, unit) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [cid, kid, serial, status, w?.id ?? null, name ?? null, unit ?? null])).id;
  const cp = {
    r1H: await copy(A, k.H, 1, 'utlamnad', u.r1, 'Erik Sjö', '1101'), r1L: await copy(A, k.L1101, 1, 'utlamnad', u.r1, 'Erik Sjö', '1101'),
    r2H: await copy(A, k.H, 2, 'utlamnad', u.r2, 'Maria Lind', '1102'), r2L: await copy(A, k.L1102, 1, 'utlamnad', u.r2, 'Maria Lind', '1102'),
    stockH: await copy(A, k.H, 3, 'lager'), rBK: await copy(B, k.BK, 1, 'utlamnad', u.rB, 'Ali Karimi', 'Lager'),
  };
  await c.query(`insert into locksmith_prices (locksmith_id, item, price_kr) values ($1,'nyckel',450),($2,'nyckel',500)`, [L1, L2]);
  await c.end();
  devOutbox.length = 0;
  return { L1, L2, A, B, C, u, k, cp };
}

export const app = buildApp();
export async function call(method: string, url: string, who?: Who, body?: any, headers: Record<string, string> = {}) {
  const r = await app.inject({ method: method as any, url, payload: body, headers: { 'x-nu': '1', ...(who?.cookie ? { cookie: who.cookie } : {}), ...headers } });
  let json: any = null; try { json = r.json(); } catch { /* inte json */ }
  return { status: r.statusCode, json, body: r.body, cookie: r.cookies.find(x => x.name === 'nu_session') };
}
/** Loggar in: lösenord + engångskod för administratörer, e-postkod för boende. */
export async function login(w: Who) {
  if (w.totp) {
    const p = await call('POST', '/api/login/password', undefined, { email: w.email, password: PW });
    if (p.status !== 200) throw new Error('login ' + p.status + p.body);
    const t = await call('POST', '/api/login/totp', { ...w, cookie: `nu_session=${p.cookie!.value}` }, { code: totpAt(w.totp, Math.floor(Date.now() / 30000)) });
    if (t.status !== 200) throw new Error('totp ' + t.status + JSON.stringify(t.json));
    w.cookie = `nu_session=${t.cookie!.value}`;
  } else {
    devOutbox.length = 0;
    await call('POST', '/api/login/code/request', undefined, { email: w.email });
    const code = devOutbox.find(m => m.to === w.email)!.text.match(/\d{6}/)![0];
    const v = await call('POST', '/api/login/code/verify', undefined, { email: w.email, code });
    if (v.status !== 200) throw new Error('code ' + v.status);
    w.cookie = `nu_session=${v.cookie!.value}`;
  }
  return w;
}
export async function loginAll(u: Record<string, Who>) { for (const w of Object.values(u)) await login(w); }

/** Kör SQL direkt som appens databasroll, som en viss användare. Visar vad databasen själv släpper igenom. */
export async function sqlAs(uid: string, sql: string, p: any[] = []) {
  const c = new pg.Client({ connectionString: 'postgres://nu_app:appdev@localhost:5433/nu_test' }); await c.connect();
  try { await c.query('begin'); await c.query("select set_config('app.uid',$1,true)", [uid]); const r = await c.query(sql, p); await c.query('commit'); return r.rows; }
  catch (e) { await c.query('rollback'); throw e; } finally { await c.end(); }
}
export const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
