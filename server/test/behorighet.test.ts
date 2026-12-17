// Behörighetstester. Varje test visar att servern OCH databasen stoppar det som inte är tillåtet.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { seed, call, login, loginAll, sqlAs, SIG, app, owner, PW, type Who } from './helpers.js';
import { devOutbox } from '../src/mail.js';
import { closeDb } from '../src/db.js';
import { resetLookupLimit } from '../src/routes/resident.js';
import { totpAt, checkTotp } from '../src/totp.js';

let S: Awaited<ReturnType<typeof seed>>;
let u: Record<string, Who>;
beforeAll(async () => { S = await seed(); u = S.u; await loginAll(u); });
afterAll(async () => { await app.close(); await closeDb(); });

async function residentOrder(w: Who, cid: string, keyId: string, pickup: any = { self: true }) {
  const r = await call('POST', `/api/c/${cid}/orders`, w, { items: [{ key_id: keyId, quantity: 1 }], pickup });
  return r;
}

describe('Inloggning och tvåfaktor', () => {
  it('engångskoderna följer standarden (RFC 6238, testvektor)', () => {
    // Testvektor från RFC 6238: hemlighet "12345678901234567890", tid 59 s -> 287082
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totpAt(secret, Math.floor(59 / 30))).toBe('287082');
    expect(checkTotp('287082', secret, 59_000)).toBe(true);
    expect(checkTotp('000000', secret, 59_000)).toBe(false);
  });

  it('administratör med rätt lösenord men utan engångskod kommer inte in', async () => {
    const p = await call('POST', '/api/login/password', undefined, { email: u.aA.email, password: PW });
    expect(p.status).toBe(200);
    expect(p.json.next).toBe('totp');
    const me = await call('GET', '/api/me', { ...u.aA, cookie: `nu_session=${p.cookie!.value}` });
    expect(me.status).toBe(401);
    const reg = await call('GET', `/api/c/${S.A}/register`, { ...u.aA, cookie: `nu_session=${p.cookie!.value}` });
    expect(reg.status).toBe(401);
  });

  it('fel engångskod nekas och loggas', async () => {
    const p = await call('POST', '/api/login/password', undefined, { email: u.ls1.email, password: PW });
    const t = await call('POST', '/api/login/totp', { ...u.ls1, cookie: `nu_session=${p.cookie!.value}` }, { code: '000000' });
    expect(t.status).toBe(401);
    const log = await sqlAs(u.owner.id, `select event, detail from security_log where actor_user_id = $1 and event = 'login_failed'`, [u.ls1.id]);
    expect(log.some((l: any) => l.detail.step === 'totp')).toBe(true);
  });

  it('administratörer kan inte logga in med e-postkod', async () => {
    devOutbox.length = 0;
    await call('POST', '/api/login/code/request', undefined, { email: u.aA.email });
    expect(devOutbox.length).toBe(0);
  });

  it('fel lösenord loggas, och för många försök spärrar inloggningen en stund', async () => {
    for (let i = 0; i < 8; i++) expect((await call('POST', '/api/login/password', undefined, { email: u.bA.email, password: 'fel' })).status).toBe(401);
    expect((await call('POST', '/api/login/password', undefined, { email: u.bA.email, password: PW })).status).toBe(429);
    const log = await sqlAs(u.owner.id, `select count(*)::int n from security_log where event = 'login_failed' and actor_user_id = $1`, [u.bA.id]);
    expect(log[0].n).toBeGreaterThanOrEqual(8);
    const c = owner(); await c.connect(); await c.query('truncate login_attempts'); await c.end();
  });

  it('anrop utan appens rubrik stoppas (skydd mot förfalskade anrop)', async () => {
    const r = await app.inject({ method: 'POST', url: `/api/c/${S.A}/lost`, payload: { copy_id: S.cp.r1H }, headers: { cookie: u.r1.cookie! } });
    expect(r.statusCode).toBe(403);
  });

  it('blir en boende administratör räcker inte längre e-postkoden', async () => {
    const w: Who = { ...u.rC };
    await login(w);
    expect((await call('GET', '/api/me', w)).status).toBe(200);
    const c = owner(); await c.connect();
    await c.query(`update memberships set role = 'admin' where user_id = $1`, [w.id]);
    expect((await call('GET', '/api/me', w)).status).toBe(401);
    await c.query(`update memberships set role = 'resident' where user_id = $1`, [w.id]); await c.end();
  });

  it('inloggningen loggas', async () => {
    const log = await sqlAs(u.owner.id, `select count(*)::int n from security_log where event = 'login_ok'`);
    expect(log[0].n).toBeGreaterThanOrEqual(9);
  });
});

describe('Boende ser bara sitt eget', () => {
  it('Mina nycklar visar bara mina nycklar', async () => {
    const r = await call('GET', `/api/c/${S.A}/my/keys`, u.r1);
    expect(r.status).toBe(200);
    expect(r.json.map((x: any) => x.id).sort()).toEqual([S.cp.r1H, S.cp.r1L].sort());
  });
  it('databasen själv släpper bara igenom mina nycklar', async () => {
    const rows = await sqlAs(u.r1.id, 'select holder_user_id from key_copies');
    expect(rows.length).toBe(2);
    expect(rows.every((r: any) => r.holder_user_id === u.r1.id)).toBe(true);
    expect(await sqlAs(u.r1.id, 'select * from receipts')).toEqual([]);
    expect(await sqlAs(u.r1.id, 'select * from lock_systems')).toEqual([]);
    expect(await sqlAs(u.r1.id, 'select * from cylinders')).toEqual([]);
    const users = await sqlAs(u.r1.id, 'select id from users');
    expect(users.map((x: any) => x.id)).toEqual([u.r1.id]);
  });
  it('kan inte se en annan kunds data', async () => {
    expect((await call('GET', `/api/c/${S.B}/my/keys`, u.r1)).status).toBe(403);
    expect((await call('GET', `/api/c/${S.B}/orderable`, u.r1)).status).toBe(403);
  });
  it('kan inte se registret, söka, exportera eller se alla beställningar', async () => {
    for (const p of ['register', 'search?q=Maria', 'export.csv', 'orders', 'receipts', 'lost', 'residents', 'prices'])
      expect((await call('GET', `/api/c/${S.A}/${p}`, u.r1)).status, p).toBe(403);
  });
  it('kan bara beställa nycklar man får beställa', async () => {
    const r = await call('GET', `/api/c/${S.A}/orderable`, u.r1);
    expect(Object.keys(r.json)).toEqual(['price']); // ingen lista över nycklar
    expect((await residentOrder(u.r1, S.A, S.k.L1102)).status).toBe(400); // grannens lägenhet
    expect((await residentOrder(u.r1, S.A, S.k.FS)).status).toBe(400);    // fastighetsskötarens nyckel
    expect((await residentOrder(u.r1, S.A, S.k.BK)).status).toBe(400);    // annan kunds nyckel
  });
  it('Någon annan hämtar: för- och efternamn krävs, och inga siffror', async () => {
    expect((await residentOrder(u.r1, S.A, S.k.H, { first: 'Lisa' })).status).toBe(400);
    expect((await residentOrder(u.r1, S.A, S.k.H, { first: 'Lisa', last: '' })).status).toBe(400);
    expect((await residentOrder(u.r1, S.A, S.k.H, { first: 'Lisa', last: '123456' })).status).toBe(400);
  });
  it('kan inte rapportera någon annans nyckel som borttappad', async () => {
    expect((await call('POST', `/api/c/${S.A}/lost`, u.r1, { copy_id: S.cp.r2H })).status).toBe(400);
    const rows = await sqlAs(u.owner.id, 'select 1'); expect(rows.length).toBe(1);
  });
  it('ser bara sina egna beställningar', async () => {
    await residentOrder(u.r2, S.A, S.k.H);
    const mine = await call('GET', `/api/c/${S.A}/my/orders`, u.r1);
    expect(mine.json.every((o: any) => o.pickup_name !== 'Maria Lind')).toBe(true);
    const rows = await sqlAs(u.r1.id, 'select created_by from orders');
    expect(rows.every((o: any) => o.created_by === u.r1.id)).toBe(true);
  });
});

describe('Hela flödet: boende → styrelsen → låssmeden', () => {
  let oid = '';
  it('boende beställer, någon annan hämtar', async () => {
    devOutbox.length = 0;
    const r = await residentOrder(u.r1, S.A, S.k.H, { first: 'Lisa', last: 'Sjö' });
    expect(r.status).toBe(200);
    oid = r.json.id;
    // Styrelsen får ett mejl som bara säger att det finns något nytt
    const m = devOutbox.find(x => x.to === u.aA.email)!;
    expect(m.text).not.toMatch(/Erik|Lisa|Portnyckel|H-|1101|Lindvägen/);
  });
  it('låssmeden ser inte beställningen innan den är godkänd', async () => {
    const r = await call('GET', '/api/ls/orders', u.ls1);
    expect(r.json.find((o: any) => o.id === oid)).toBeUndefined();
    expect(await sqlAs(u.ls1.id, 'select * from orders where id = $1', [oid])).toEqual([]);
    expect((await call('POST', `/api/ls/orders/${oid}/ready`, u.ls1)).status).toBe(400);
  });
  it('en annan kunds styrelse kan inte godkänna', async () => {
    expect((await call('POST', `/api/c/${S.B}/orders/${oid}/approve`, u.bA, {})).status).toBe(400);
    expect((await call('POST', `/api/c/${S.A}/orders/${oid}/approve`, u.bA, {})).status).toBe(403);
  });
  it('styrelsen godkänner och det loggas', async () => {
    expect((await call('POST', `/api/c/${S.A}/orders/${oid}/approve`, u.aA, {})).status).toBe(200);
    const log = await sqlAs(u.owner.id, `select actor_user_id from security_log where event = 'order_approved' and target = $1`, [oid]);
    expect(log[0].actor_user_id).toBe(u.aA.id);
  });
  it('rätt låssmed ser den, men bara det som behövs', async () => {
    const r = await call('GET', '/api/ls/orders', u.ls1);
    const o = r.json.find((x: any) => x.id === oid);
    expect(o.pickup_name).toBe('Lisa Sjö');
    expect(o.pickup_is_other).toBe(true);
    expect(o.items[0].system_number).toBe('DEMO-4471');
    expect(JSON.stringify(o)).not.toMatch(/1101|Erik/); // inte lägenhet eller vem som beställde
  });
  it('en annan låssmed ser den inte och kan inte röra den', async () => {
    const r = await call('GET', '/api/ls/orders', u.ls2);
    expect(r.json.find((x: any) => x.id === oid)).toBeUndefined();
    expect((await call('POST', `/api/ls/orders/${oid}/ready`, u.ls2)).status).toBe(400);
    expect(await sqlAs(u.ls2.id, 'select * from orders where id = $1', [oid])).toEqual([]);
    const upd = await sqlAs(u.ls2.id, `update orders set status = 'klar' where id = $1 returning id`, [oid]);
    expect(upd).toEqual([]);
  });
  it('låssmeden kan inte ändra vem som hämtar', async () => {
    await expect(sqlAs(u.ls1.id, `update orders set pickup_name = 'Någon Annan' where id = $1`, [oid])).rejects.toThrow();
  });
  it('låssmeden markerar klar att hämta', async () => {
    expect((await call('POST', `/api/ls/orders/${oid}/ready`, u.ls1)).status).toBe(200);
  });
  it('utlämning: fel person får inte hämta, leg och underskrift krävs', async () => {
    expect((await call('POST', `/api/ls/orders/${oid}/handout`, u.ls1, { recipient_name: 'Erik Sjö', id_checked: true, signature: SIG })).status).toBe(400);
    expect((await call('POST', `/api/ls/orders/${oid}/handout`, u.ls1, { recipient_name: 'Lisa Sjö', id_checked: false, signature: SIG })).status).toBe(400);
    expect((await call('POST', `/api/ls/orders/${oid}/handout`, u.ls1, { recipient_name: 'Lisa Sjö', id_checked: true })).status).toBe(400);
    expect((await call('POST', `/api/ls/orders/${oid}/handout`, u.ls2, { recipient_name: 'Lisa Sjö', id_checked: true, signature: SIG })).status).toBe(400);
  });
  it('rätt person hämtar: kvittens sparas, leg-kontroll loggas utan id-nummer', async () => {
    expect((await call('POST', `/api/ls/orders/${oid}/handout`, u.ls1, { recipient_name: 'lisa sjö', id_checked: true, signature: SIG })).status).toBe(200);
    const log = await sqlAs(u.owner.id, `select event, actor_user_id, detail from security_log where target = $1 and event in ('id_checked','handout')`, [oid]);
    expect(log.map((l: any) => l.event).sort()).toEqual(['handout', 'id_checked']);
    expect(log.every((l: any) => l.actor_user_id === u.ls1.id)).toBe(true);
    // Slumpade id:n (uuid) kan innehålla många siffror i rad, så de tas bort innan kontrollen.
    expect(JSON.stringify(log).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")).not.toMatch(/personnummer|\d{6,}/);
  });
  it('efteråt ser låssmeden varken beställningen, kvittensen eller vem som har nyckeln', async () => {
    const r = await call('GET', '/api/ls/orders', u.ls1);
    expect(r.json.find((x: any) => x.id === oid)).toBeUndefined();
    expect(await sqlAs(u.ls1.id, 'select * from receipts')).toEqual([]);
    expect(await sqlAs(u.ls1.id, 'select * from key_copies')).toEqual([]);
    // Låsschemat (nycklarnas märkning och namn) ser låssmeden för att kunna uppdatera det, men bara hos egna kunder.
    expect((await sqlAs(u.ls1.id, 'select distinct customer_id from keys')).map((x: any) => x.customer_id)).toEqual([S.A]);
    expect(await sqlAs(u.ls1.id, 'select * from lost_reports')).toEqual([]);
  });
  it('nyckeln är registrerad på den boende, och kvittensen syns för styrelsen', async () => {
    const mine = await call('GET', `/api/c/${S.A}/my/keys`, u.r1);
    expect(mine.json.filter((k: any) => k.designation === 'H').length).toBe(2);
    const rec = await call('GET', `/api/c/${S.A}/receipts`, u.aA);
    expect(rec.json[0].recipient_name).toBe('Lisa Sjö');
    expect(rec.json[0].id_checked_by_name).toBe('Jonas Ström');
    expect(JSON.stringify(rec.json)).not.toMatch(/base64/); // underskriften skickas inte i listan
    const raw = await sqlAs(u.aA.id, 'select signature_enc from receipts limit 1');
    expect(raw[0].signature_enc).not.toMatch(/image\/png/); // och den är krypterad i databasen
  });
});

describe('Låssmeden ser bara det som behövs', () => {
  it('kunder: bara namn, adminkonton och låssystemens nummer', async () => {
    const r = await call('GET', '/api/ls/customers', u.ls1);
    expect(r.json.map((c: any) => c.name)).toEqual(['Brf Lindgården']);
    const s = JSON.stringify(r.json);
    expect(s).toMatch(/Anna Berg/);
    expect(s).toMatch(/DEMO-4471/);
    expect(s).not.toMatch(/Erik|Maria|Nordlund|Björken/);
  });
  it('kommer inte åt kundens register, sökning, export eller boendelista', async () => {
    for (const p of ['register', 'search?q=Erik', 'export.csv', 'orders', 'receipts', 'lost', 'residents', 'prices', 'my/keys'])
      expect((await call('GET', `/api/c/${S.A}/${p}`, u.ls1)).status, p).toBe(403);
  });
  it('databasen visar inga boende för låssmeden', async () => {
    const users = await sqlAs(u.ls1.id, 'select name from users');
    expect(users.map((x: any) => x.name).sort()).toEqual(['Anna Berg', 'Jonas Ström']);
    const m = await sqlAs(u.ls1.id, 'select role from memberships');
    expect(m.every((x: any) => x.role === 'admin')).toBe(true);
  });
  it('om kunden väljer att låssmeden sköter boendelistan syns de boende', async () => {
    const c = owner(); await c.connect();
    await c.query('update customers set residents_by_locksmith = true where id = $1', [S.A]);
    const users = await sqlAs(u.ls1.id, 'select name from users');
    expect(users.map((x: any) => x.name)).toContain('Erik Sjö');
    await c.query('update customers set residents_by_locksmith = false where id = $1', [S.A]); await c.end();
  });
  it('ser aldrig kundens eget pris till boende', async () => {
    await call('PUT', `/api/c/${S.A}/prices`, u.aA, { mode: 'own', own: { nyckel: 600 } });
    expect(await sqlAs(u.ls1.id, 'select * from customer_prices')).toEqual([]);
  });
  it('en låssmed utan konto hos kunden ser ingenting där', async () => {
    const r = await call('GET', '/api/ls/customers', u.ls2);
    expect(r.json.map((c: any) => c.name)).toEqual(['Nordlund Bygg AB']);
    expect(await sqlAs(u.ls2.id, 'select * from lock_systems where customer_id = $1', [S.A])).toEqual([]);
  });
});

describe('Styrelsen', () => {
  it('ser bara sin egen förenings register, sökning och export', async () => {
    expect((await call('GET', `/api/c/${S.B}/register`, u.aA)).status).toBe(403);
    expect((await call('GET', `/api/c/${S.B}/search?q=Ali`, u.aA)).status).toBe(403);
    expect((await call('GET', `/api/c/${S.B}/export.csv`, u.aA)).status).toBe(403);
    const s = await call('GET', `/api/c/${S.A}/search?q=a`, u.aA);
    expect(s.json.length).toBeGreaterThan(0);
    expect(JSON.stringify(s.json)).not.toMatch(/Ali Karimi/);
    expect(await sqlAs(u.aA.id, 'select * from key_copies where customer_id = $1', [S.B])).toEqual([]);
  });
  it('export loggas', async () => {
    const r = await call('GET', `/api/c/${S.A}/export.csv`, u.aA);
    expect(r.status).toBe(200);
    expect(r.body).toMatch(/Erik Sjö/);
    const log = await sqlAs(u.owner.id, `select actor_user_id from security_log where event = 'export'`);
    expect(log[0].actor_user_id).toBe(u.aA.id);
  });
  it('pris till boende: eget pris syns för boende, låssmedens pris döljs', async () => {
    const r = await call('GET', `/api/c/${S.A}/orderable`, u.r1);
    expect(r.json.price).toBe(600);
    await call('PUT', `/api/c/${S.A}/prices`, u.aA, { mode: 'locksmith' });
    expect((await call('GET', `/api/c/${S.A}/orderable`, u.r1)).json.price).toBe(450);
    expect(await sqlAs(u.r1.id, 'select * from locksmith_prices')).toEqual([]);
  });
  it('lämnar ut från förrådet mot leg och underskrift', async () => {
    const bad = await call('POST', `/api/c/${S.A}/handout`, u.aA, { copy_ids: [S.cp.stockH], recipient_name: 'Karl Ek', id_checked: false, signature: SIG });
    expect(bad.status).toBe(400);
    const ok = await call('POST', `/api/c/${S.A}/handout`, u.aA, { copy_ids: [S.cp.stockH], recipient_name: 'Karl Ek', id_checked: true, signature: SIG });
    expect(ok.status).toBe(200);
    const again = await call('POST', `/api/c/${S.A}/handout`, u.aA, { copy_ids: [S.cp.stockH], recipient_name: 'Karl Ek', id_checked: true, signature: SIG });
    expect(again.status).toBe(400);
  });
  it('borttappad nyckel blir "rapporterad borttappad" och styrelsen beställer låsbyte', async () => {
    expect((await call('POST', `/api/c/${S.A}/lost`, u.r2, { copy_id: S.cp.r2H })).status).toBe(200);
    const k = await call('GET', `/api/c/${S.A}/my/keys`, u.r2);
    expect(k.json.find((x: any) => x.id === S.cp.r2H).status).toBe('rapporterad_borttappad');
    const lost = await call('GET', `/api/c/${S.A}/lost`, u.aA);
    const l = lost.json[0];
    expect(l.doors).toBe('Entré Lindvägen 4');
    const d = await call('POST', `/api/c/${S.A}/lost/${l.id}/decide`, u.aA, { decision: 'byt' });
    expect(d.status).toBe(200);
    const ls = await call('GET', '/api/ls/orders', u.ls1);
    expect(ls.json.find((o: any) => o.id === d.json.order_id).kind).toBe('lasbyte');
  });
});

describe('Utan låssmed', () => {
  it('godkänd beställning mejlas till kundens egen låssmed, och styrelsen markerar klar själv', async () => {
    const o = await residentOrder(u.rC, S.C, S.k.CH, { first: 'Gun', last: 'Ström' });
    devOutbox.length = 0;
    expect((await call('POST', `/api/c/${S.C}/orders/${o.json.id}/approve`, u.cA, {})).status).toBe(200);
    const m = devOutbox.find(x => x.to === 'egen@egenlas.example')!;
    expect(m.text).toMatch(/Gun Ström/);
    expect(m.text).toMatch(/legitimation/);
    expect(m.text).toMatch(/DEMO-6620/);
    expect((await call('POST', `/api/c/${S.C}/orders/${o.json.id}/ready`, u.cA)).status).toBe(200);
    expect((await call('POST', `/api/c/${S.C}/orders/${o.json.id}/picked-up`, u.cA)).status).toBe(200);
  });
  it('en styrelse med ansluten låssmed kan inte själv markera klar', async () => {
    const o = await residentOrder(u.r1, S.A, S.k.L1101);
    await call('POST', `/api/c/${S.A}/orders/${o.json.id}/approve`, u.aA, {});
    expect((await call('POST', `/api/c/${S.A}/orders/${o.json.id}/ready`, u.aA)).status).toBe(400);
  });
});

describe('Ägaren', () => {
  it('ser inte vem som har vilken nyckel eller kvittenser', async () => {
    expect((await call('GET', `/api/c/${S.A}/register`, u.owner)).status).toBe(403);
    expect(await sqlAs(u.owner.id, 'select * from key_copies')).toEqual([]);
    expect(await sqlAs(u.owner.id, 'select * from receipts')).toEqual([]);
    expect(await sqlAs(u.owner.id, 'select * from orders')).toEqual([]);
  });
  it('skapar kund, adminkonto med inbjudan och låsschema för hand', async () => {
    const c = await call('POST', '/api/owner/customers', u.owner, { name: 'Brf Testgården', type: 'brf', locksmith_id: S.L1 });
    expect(c.status).toBe(200);
    devOutbox.length = 0;
    const a = await call('POST', `/api/owner/customers/${c.json.id}/admins`, u.owner, { name: 'Test Testsson', email: 'test@testgarden.example' });
    expect(a.status).toBe(200);
    expect(devOutbox[0].text).toMatch(/inbjudan\//);
    const s = await call('POST', `/api/c/${c.json.id}/schema/systems`, u.owner, { name: 'Huvudsystem', system_number: 'DEMO-1' });
    const cy = await call('POST', `/api/c/${c.json.id}/schema/cylinders`, u.owner, { system_id: s.json.id, designation: 'E1', location: 'Entré' });
    const k = await call('POST', `/api/c/${c.json.id}/schema/keys`, u.owner, { system_id: s.json.id, designation: 'H', name: 'Portnyckel', cylinder_ids: [cy.json.id], resident_orderable: true });
    expect(k.status).toBe(200);
  });
  it('koder går inte att skriva in i låsschemat', async () => {
    const r = await call('POST', `/api/c/${S.A}/schema/cylinders`, u.owner, { system_id: (await sqlAs(u.owner.id, 'select id from lock_systems where customer_id = $1', [S.A]))[0].id, designation: 'X1', location: 'Kod 3 4 5 6 7 12345' });
    expect(r.status).toBe(400);
    const c = owner(); await c.connect();
    await expect(c.query(`update keys set name = 'Nyckel 123456' where id = $1`, [S.k.H])).rejects.toThrow();
    await c.end();
  });
  it('andra kan inte göra ägarens saker', async () => {
    for (const w of [u.aA, u.ls1, u.r1])
      expect((await call('POST', '/api/owner/customers', w, { name: 'Fusk AB', type: 'foretag', locksmith_id: S.L1 })).status).toBe(403);
    expect((await call('GET', '/api/owner/security-log', u.aA)).status).toBe(403);
  });
  it('säkerhetsloggen kan inte ändras eller raderas', async () => {
    const c = owner(); await c.connect();
    await expect(c.query(`update security_log set event = 'x'`)).rejects.toThrow();
    await expect(c.query(`delete from security_log`)).rejects.toThrow();
    await c.end();
    await expect(sqlAs(u.owner.id, `delete from security_log`)).rejects.toThrow();
  });
  it('appens databasanslutning kommer inte åt lösenord, tvåfaktornycklar eller sessioner', async () => {
    await expect(sqlAs(u.owner.id, 'select password_hash from users')).rejects.toThrow();
    await expect(sqlAs(u.owner.id, 'select totp_secret_enc from users')).rejects.toThrow();
    await expect(sqlAs(u.owner.id, 'select * from sessions')).rejects.toThrow();
  });
});

describe('Läs av nyckeln', () => {
  const look = (w: Who, cid: string, marking: string) => call('POST', `/api/c/${cid}/key-lookup`, w, { marking });
  it('hittar nycklar som den boende får beställa, hur märkningen än skrivs', async () => {
    for (const m of ['H', 'h', ' H ', 'DEMO-4471 H', 'H 3'])
      expect((await look(u.r1, S.A, m)).json.key?.id, m).toBe(S.k.H);
    for (const m of ['L11', 'l 11', 'L-11'])
      expect((await look(u.r1, S.A, m)).json.key?.id, m).toBe(S.k.L1101);
  });
  it('hittar inte grannens lägenhetsnyckel, fastighetsskötarens nyckel eller en annan kunds', async () => {
    expect((await look(u.r1, S.A, 'L12')).json).toEqual({ found: false });
    expect((await look(u.r1, S.A, 'FS')).json).toEqual({ found: false });
    expect((await look(u.r1, S.B, 'H')).status).toBe(403);
    expect((await look(u.ls1, S.A, 'H')).status).toBe(403);
  });
  it('det som skrevs sparas och loggas aldrig', async () => {
    await look(u.r1, S.A, 'QX7Z');
    const c = owner(); await c.connect();
    const dump = (await c.query(`select string_agg(t::text, ' ') s from (
      select detail::text t from security_log union all select target::text from security_log
      union all select key_designation from order_items union all select designation from keys) x`)).rows[0].s ?? '';
    await c.end();
    expect(dump).not.toMatch(/QX7Z/);
  });
  it('för många försök stoppas en stund', async () => {
    let last = 0;
    for (let i = 0; i < 22; i++) last = (await look(u.r2, S.A, 'ZZ' + i)).status;
    expect(last).toBe(429);
    resetLookupLimit();
  });
});

describe('Låsschemat', () => {
  const sysA = async () => (await sqlAs(u.owner.id, 'select id from lock_systems where customer_id = $1', [S.A]))[0].id;
  const sysC = async () => (await sqlAs(u.owner.id, 'select id from lock_systems where customer_id = $1', [S.C]))[0].id;
  it('låssmeden lägger in dörrar och nycklar hos sin egen kund', async () => {
    const sid = await sysA();
    const cy = await call('POST', `/api/c/${S.A}/schema/cylinders`, u.ls1, { system_id: sid, designation: 'G1', location: 'Garage' });
    expect(cy.status).toBe(200);
    const k = await call('POST', `/api/c/${S.A}/schema/keys`, u.ls1, { system_id: sid, designation: 'G', name: 'Garagenyckel', cylinder_ids: [cy.json.id] });
    expect(k.status).toBe(200);
    const s = await call('GET', `/api/c/${S.A}/schema`, u.ls1);
    expect(s.json.keys.find((x: any) => x.designation === 'G').cylinder_ids).toEqual([cy.json.id]);
    expect(JSON.stringify(s.json)).not.toMatch(/Erik|Maria|holder/);
  });
  it('låssmeden ser fortfarande inte vem som har vilken nyckel', async () => {
    expect(await sqlAs(u.ls1.id, 'select * from key_copies')).toEqual([]);
    expect((await call('GET', `/api/c/${S.A}/register`, u.ls1)).status).toBe(403);
  });
  it('en annan låssmed, styrelsen med ansluten låssmed och boende får inte ändra schemat', async () => {
    const sid = await sysA();
    for (const w of [u.ls2, u.aA, u.r1, u.bA]) {
      expect((await call('GET', `/api/c/${S.A}/schema`, w)).status).toBe(403);
      expect((await call('POST', `/api/c/${S.A}/schema/cylinders`, w, { system_id: sid, designation: 'X9', location: 'Fusk' })).status).toBe(403);
    }
    await expect(sqlAs(u.ls2.id, `insert into cylinders (customer_id, system_id, designation, location) values ($1,$2,'X8','Fusk')`, [S.A, sid])).rejects.toThrow();
  });
  it('kunden utan ansluten låssmed sköter sitt schema själv', async () => {
    const r = await call('POST', `/api/c/${S.C}/schema/cylinders`, u.cA, { system_id: await sysC(), designation: 'K1', location: 'Källare' });
    expect(r.status).toBe(200);
  });
  it('låssmeden kan inte ta bort ett låssystem', async () => {
    await sqlAs(u.ls1.id, 'delete from lock_systems where customer_id = $1', [S.A]);
    expect((await sqlAs(u.owner.id, 'select id from lock_systems where customer_id = $1', [S.A])).length).toBe(1);
  });
  it('en nyckel som är i bruk kan inte tas bort, en oanvänd kan', async () => {
    expect((await call('DELETE', `/api/c/${S.A}/schema/keys/${S.k.H}`, u.ls1)).status).toBe(400);
    const sid = await sysA();
    const k = await call('POST', `/api/c/${S.A}/schema/keys`, u.ls1, { system_id: sid, designation: 'TMP', name: 'Felskriven' });
    expect((await call('DELETE', `/api/c/${S.A}/schema/keys/${k.json.id}`, u.ls1)).status).toBe(200);
  });
  it('en nyckel kan inte kopplas till en annan kunds dörr', async () => {
    const otherCyl = (await sqlAs(u.owner.id, 'select id from cylinders where customer_id = $1', [S.C]))[0].id;
    const r = await call('PATCH', `/api/c/${S.A}/schema/keys/${S.k.FS}`, u.ls1, { name: 'Fastighetsskötare', cylinder_ids: [otherCyl] });
    expect(r.status).toBe(400);
    const c = owner(); await c.connect();
    await expect(c.query('insert into key_cylinders (key_id, cylinder_id, customer_id) values ($1,$2,$3)', [S.k.FS, otherCyl, S.A])).rejects.toThrow();
    await c.end();
  });
  it('klistra in: dörrar och nycklar sparas tillsammans, koder stoppas och då sparas ingenting', async () => {
    const sid = await sysA();
    const ok = await call('POST', `/api/c/${S.A}/schema/import`, u.ls1, { system_id: sid,
      doors: [{ designation: 'P1', location: 'Port gården' }, { designation: 'P2', location: 'Cykelrum' }],
      keys: [{ designation: 'CY', name: 'Cykelrum', doors: ['P2'] }, { designation: 'H', name: 'Portnyckel', doors: ['E4', 'P1'] }] });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ new_doors: 2, new_keys: 1 });
    const bad = await call('POST', `/api/c/${S.A}/schema/import`, u.ls1, { system_id: sid,
      doors: [{ designation: 'P3', location: 'Vind' }], keys: [{ designation: 'V', name: 'Vind 482913', doors: ['P3'] }] });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatch(/koder/);
    expect(await sqlAs(u.owner.id, `select id from cylinders where designation = 'P3'`)).toEqual([]);
    const bad2 = await call('POST', `/api/c/${S.A}/schema/import`, u.ls1, { system_id: sid, doors: [], keys: [{ designation: 'W', name: 'Ok', doors: ['FINNSEJ'] }] });
    expect(bad2.status).toBe(400);
  });
  it('ändringar i schemat loggas', async () => {
    const l = await sqlAs(u.owner.id, `select count(*)::int n from security_log where event = 'schema_changed' and actor_user_id = $1`, [u.ls1.id]);
    expect(l[0].n).toBeGreaterThan(3);
  });
});

describe('Texter och regler i koden', () => {
  it('en tappad nyckel kallas aldrig spärrad i appen', async () => {
    const { readFileSync } = await import('node:fs');
    const ui = readFileSync(new URL('../../web/src/main.ts', import.meta.url), 'utf8');
    expect(ui).not.toMatch(/spärrad|spärrat/i);
    expect(ui).toMatch(/rapporterad borttappad/i);
  });
  it('databasen har inga kolumner för koder eller bilder av låsscheman', async () => {
    const c = owner(); await c.connect();
    const cols = (await c.query(`select table_name, column_name from information_schema.columns where table_schema = 'public'`)).rows;
    await c.end();
    expect(cols.filter((x: any) => /kod|code|bitting|delning|pinning|image|bild|photo/i.test(x.column_name) && !(x.table_name === 'login_codes' && x.column_name === 'code_hash'))).toEqual([]);
  });
});
