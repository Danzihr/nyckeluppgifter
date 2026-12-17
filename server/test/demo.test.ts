// Demoläget: ägaren kan visa appen som testkonton, aldrig som riktiga konton, och det loggas.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { seed, loginAll, sqlAs, app, owner, type Who } from './helpers.js';
import { closeDb } from '../src/db.js';

let S: Awaited<ReturnType<typeof seed>>;
let u: Record<string, Who>;
beforeAll(async () => {
  S = await seed(); u = S.u; await loginAll(u);
  const c = owner(); await c.connect();
  await c.query('update users set is_demo = true where id = any($1)', [[u.r1.id, u.aA.id, u.ls1.id, u.bA.id]]);
  await c.query('update customers set is_demo = true where id = $1', [S.A]); // B är en "riktig" kund
  await c.end();
});
afterAll(async () => { delete process.env.DEMO_MODE; await app.close(); await closeDb(); });

const cookiesOf = (r: any) => Object.fromEntries((r.cookies as any[]).map(c => [c.name, c.value]));
const req = (method: string, url: string, cookies: Record<string, string>, payload?: any) =>
  app.inject({ method: method as any, url, payload, headers: { 'x-nu': '1', cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } });
const sess = (w: Who) => ({ nu_session: w.cookie!.split('=')[1] });

describe('Demoläget', () => {
  it('är avstängt om servern inte är testservern', async () => {
    process.env.DEMO_MODE = '0';
    expect((await req('POST', '/api/owner/demo/switch', sess(u.owner), { user_id: u.r1.id })).statusCode).toBe(403);
    expect((await req('GET', '/api/owner/demo', sess(u.owner))).json().enabled).toBe(false);
    process.env.DEMO_MODE = '1';
  });
  it('listar bara testkonton, och bara för ägaren', async () => {
    const r = await req('GET', '/api/owner/demo', sess(u.owner));
    const ids = r.json().targets.map((t: any) => t.id).sort();
    expect(ids).toEqual([u.r1.id, u.aA.id, u.ls1.id].sort()); // bA är markerad men har en riktig kund
    for (const w of [u.aA, u.ls1, u.r1]) expect((await req('GET', '/api/owner/demo', sess(w))).statusCode).toBe(403);
  });
  it('andra än ägaren kan inte byta konto', async () => {
    for (const w of [u.aA, u.ls1, u.r1]) expect((await req('POST', '/api/owner/demo/switch', sess(w), { user_id: u.r1.id })).statusCode).toBe(403);
  });
  it('riktiga konton går aldrig att visa', async () => {
    for (const w of [u.r2, u.bA, u.ls2, u.cA])
      expect((await req('POST', '/api/owner/demo/switch', sess(u.owner), { user_id: w.id })).statusCode, w.email).toBe(400);
  });
  it('ägaren visar som boende och kommer tillbaka, och allt loggas', async () => {
    const sw = await req('POST', '/api/owner/demo/switch', sess(u.owner), { user_id: u.r1.id });
    expect(sw.statusCode).toBe(200);
    const c1 = { ...sess(u.owner), ...cookiesOf(sw) };
    const me = (await req('GET', '/api/me', c1)).json();
    expect(me.id).toBe(u.r1.id);
    expect(me.demo).toBe(true);
    // Som boende kommer man inte åt ägarens saker.
    expect((await req('GET', '/api/owner/overview', c1)).statusCode).toBe(403);
    // Byte direkt till styrelsen utan att gå tillbaka.
    const sw2 = await req('POST', '/api/owner/demo/switch', c1, { user_id: u.aA.id });
    expect(sw2.statusCode).toBe(403); // man är boende nu, inte ägare: måste gå tillbaka först
    const back = await req('POST', '/api/demo/back', c1);
    expect(back.statusCode).toBe(200);
    const c2 = { ...c1, ...cookiesOf(back) };
    expect((await req('GET', '/api/me', c2)).json().owner).toBe(true);
    // Demoinloggningen finns inte kvar.
    expect((await req('GET', '/api/me', { nu_session: cookiesOf(sw).nu_session })).statusCode).toBe(401);
    const log = await sqlAs(u.owner.id, `select target, detail from security_log where event = 'demo_switch' and actor_user_id = $1`, [u.owner.id]);
    expect(log.length).toBeGreaterThanOrEqual(2);
    expect(log.some((l: any) => l.target === u.r1.id)).toBe(true);
  });
  it('den som bara har demoinloggningen kan inte bli ägare', async () => {
    const sw = await req('POST', '/api/owner/demo/switch', sess(u.owner), { user_id: u.ls1.id });
    const onlyDemo = { nu_session: cookiesOf(sw).nu_session };
    expect((await req('POST', '/api/demo/back', onlyDemo)).statusCode).toBe(401);
    // En påhittad eller en annans inloggning som "tillbaka-kaka" hjälper inte.
    expect((await req('POST', '/api/demo/back', { ...onlyDemo, nu_owner_back: sess(u.aA).nu_session })).statusCode).toBe(401);
    expect((await req('POST', '/api/demo/back', { ...onlyDemo, nu_owner_back: 'pahittad' })).statusCode).toBe(401);
  });
  it('låssmedens demokonto ser fortfarande inte vem som har vilken nyckel', async () => {
    const sw = await req('POST', '/api/owner/demo/switch', sess(u.owner), { user_id: u.ls1.id });
    const c = { nu_session: cookiesOf(sw).nu_session };
    expect((await req('GET', `/api/c/${S.A}/register`, c)).statusCode).toBe(403);
  });
});
