// Gallring enligt docs/gdpr/3-gallring.md. Gamla uppgifter ska bort, nya ska vara kvar,
// och ingen annan än gallringen får komma förbi skydden.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { seed, app, owner, sqlAs, SIG, type Who } from './helpers.js';
import { closeDb } from '../src/db.js';
import { gallra } from '../src/gallring.js';

let S: Awaited<ReturnType<typeof seed>>;
let c: pg.Client;
const one = async (sql: string, p: any[] = []) => (await c.query(sql, p)).rows[0];

beforeAll(async () => { S = await seed(); c = owner(); await c.connect(); });
afterAll(async () => { await c.end(); await app.close(); await closeDb(); });

/** Lägger in en beställning direkt i databasen, med valfri ålder och status. */
async function order(who: Who, name: string, status: string, age: string) {
  return (await one(
    `insert into orders (customer_id, status, created_by, orderer_name, unit, pickup_name, created_at, decided_at, handed_out_at)
     values ($1,$2,$3,$4,'1101',$4, now() - $5::interval, now() - $5::interval, case when $2 = 'utlamnad' then now() - $5::interval end) returning id`,
    [S.A, status, who.id, name, age])).id;
}
async function receipt(name: string, oid: string | null, age: string) {
  return (await one(
    `insert into receipts (customer_id, order_id, recipient_name, items, id_checked_by, id_checked_by_name, signature_enc, created_at)
     values ($1,$2,$3,'1 st H',$4,'Anna Berg','x', now() - $5::interval) returning id`,
    [S.A, oid, name, S.u.aA.id, age])).id;
}
const exists = async (table: string, id: string) => !!(await one(`select 1 x from ${table} where id = $1`, [id]));

describe('Gallring', () => {
  let ids: Record<string, string> = {};
  beforeAll(async () => {
    const r1 = S.u.r1, r2 = S.u.r2;
    // Beställningar
    ids.oldDone = await order(r1, 'Erik Sjö', 'utlamnad', '3 years');
    ids.newDone = await order(r1, 'Erik Sjö', 'utlamnad', '6 months');
    ids.oldWaiting = await order(r1, 'Erik Sjö', 'vantar', '3 years');
    // Kvittenser: en person utan nycklar kvar, en som fortfarande har nyckel, en ny
    ids.rcptGone = await receipt('Petra Utflyttad', null, '3 years');
    ids.rcptStillHolds = await receipt('Erik Sjö', null, '3 years');
    ids.rcptNew = await receipt('Petra Utflyttad', null, '3 months');
    // Återlämnad nyckel för länge sedan
    ids.oldReturned = (await one(`insert into key_copies (customer_id, key_id, serial, status, holder_name, unit, since)
      values ($1,$2,90,'aterlamnad','Petra Utflyttad','1103', current_date - 1100) returning id`, [S.A, S.k.H])).id;
    ids.newReturned = (await one(`insert into key_copies (customer_id, key_id, serial, status, holder_name, unit, since)
      values ($1,$2,91,'aterlamnad','Olle Nyss','1104', current_date - 100) returning id`, [S.A, S.k.H])).id;
    // Stängda konton
    await c.query(`update users set active = false where id = $1`, [r2.id]);
    await c.query(`update users set deactivated_at = now() - interval '40 days' where id = $1`, [r2.id]);
    await c.query(`update users set active = false where id = $1`, [S.u.rB.id]); // nyss stängt
    // Säkerhetslogg och inloggning
    await c.query(`insert into security_log (at, event) values (now() - interval '13 months', 'login_ok'), (now() - interval '11 months', 'login_ok')`);
    await c.query(`insert into login_codes (user_id, purpose, code_hash, expires_at) values ($1,'login','x', now() - interval '1 hour'), ($1,'login','y', now() + interval '5 minutes')`, [r1.id]);
    await c.query(`insert into sessions (token_hash, user_id, expires_at) values ('gammal', $1, now() - interval '1 day'), ('aktiv', $1, now() + interval '1 day')`, [r1.id]);
    await gallra();
  });

  it('tar bort namnen i beställningar som lämnades ut för mer än 2 år sedan, men inte i nya eller pågående', async () => {
    expect((await one('select orderer_name, pickup_name, unit from orders where id = $1', [ids.oldDone]))).toEqual({ orderer_name: 'Gallrad', pickup_name: 'Gallrad', unit: null });
    expect((await one('select orderer_name from orders where id = $1', [ids.newDone])).orderer_name).toBe('Erik Sjö');
    expect((await one('select orderer_name from orders where id = $1', [ids.oldWaiting])).orderer_name).toBe('Erik Sjö');
  });
  it('raderar gamla kvittenser bara när personen inte har någon nyckel kvar', async () => {
    expect(await exists('receipts', ids.rcptGone)).toBe(false);
    expect(await exists('receipts', ids.rcptStillHolds)).toBe(true);
    expect(await exists('receipts', ids.rcptNew)).toBe(true);
  });
  it('tar bort vem som hade en nyckel 2 år efter återlämning', async () => {
    expect(await one('select holder_name, unit from key_copies where id = $1', [ids.oldReturned])).toEqual({ holder_name: null, unit: null });
    expect((await one('select holder_name from key_copies where id = $1', [ids.newReturned])).holder_name).toBe('Olle Nyss');
    expect((await one('select holder_name from key_copies where id = $1', [S.cp.r1H])).holder_name).toBe('Erik Sjö');
  });
  it('rensar konton 30 dagar efter att de stängts, men inte tidigare', async () => {
    const r2 = await one('select email, name, phone, password_hash from users where id = $1', [S.u.r2.id]);
    expect(r2.name).toBe('Gallrad');
    expect(r2.email).toMatch(/@gallrad\.invalid$/);
    expect(r2.password_hash).toBeNull();
    expect(await one('select 1 x from memberships where user_id = $1', [S.u.r2.id])).toBeUndefined();
    expect((await one('select name from users where id = $1', [S.u.rB.id])).name).toBe('Ali Karimi');
  });
  it('raderar säkerhetslogg äldre än 12 månader och loggar att gallringen körts', async () => {
    const ages = (await c.query(`select event from security_log where at < now() - interval '12 months'`)).rows;
    expect(ages).toHaveLength(0);
    expect(await one(`select 1 x from security_log where at < now() - interval '10 months' and at > now() - interval '12 months'`)).toBeTruthy();
    const g = await one(`select detail from security_log where event = 'gallring' order by id desc limit 1`);
    expect(g.detail.bestallningar).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(g.detail)).not.toMatch(/Erik|Petra|@/);
  });
  it('tar bort gamla inloggningskoder och utgångna sessioner', async () => {
    expect((await c.query('select code_hash from login_codes')).rows.map(r => r.code_hash)).toEqual(['y']);
    expect((await c.query('select token_hash from sessions')).rows.map(r => r.token_hash)).toEqual(['aktiv']);
  });
  it('ingen annan kan låtsas vara gallringen', async () => {
    // Appens roll kan inte radera i loggen, inte ens med gallringens inställning
    await expect(sqlAs(S.u.owner.id, `select set_config('app.gallring','on',true); delete from security_log`)).rejects.toThrow();
    // Inte ens databasägaren kommer förbi skyddet med en gissad nyckel
    await c.query('begin');
    await c.query(`select set_config('app.gallring','on',true)`);
    await expect(c.query(`delete from security_log`)).rejects.toThrow();
    await c.query('rollback');
    await c.query('begin');
    await c.query(`select set_config('app.gallring','on',true)`);
    await expect(c.query(`update orders set orderer_name = 'Någon Annan' where id = $1`, [ids.newDone])).rejects.toThrow();
    await c.query('rollback');
    // Appen kan inte läsa den hemliga nyckeln
    await expect(sqlAs(S.u.owner.id, 'select v from app.gallring_nyckel')).rejects.toThrow();
  });
  it('inloggningsanslutningen får inte köra gallringen', async () => {
    const a = new pg.Client({ connectionString: 'postgres://nu_auth:authdev@localhost:5433/nu_test' }); await a.connect();
    await expect(a.query('select app.gallra()')).rejects.toThrow();
    await a.end();
  });
});
void SIG;
