// Lösenordsskyddet för testadressen: formuläret måste gå att skicka från vår egen sida, men inte från andra webbplatser.
import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { registerGate } from '../src/gate.js';

const app = buildApp();
registerGate(app, 'Testgrind2026');
app.get('/', async () => 'appen');
for (const u of ['/manifest.webmanifest', '/icon-192.png', '/icon-512-maskable.png']) app.get(u, async () => 'publik fil');
afterAll(async () => { await app.close(); });
const host = 'pilot.exempel.se';
const post = (pw: string, headers: Record<string, string>) => app.inject({ method: 'POST', url: '/__gate', headers: { host, 'content-type': 'application/x-www-form-urlencoded', ...headers }, payload: `pw=${encodeURIComponent(pw)}` });
const cookieOf = (r: any) => String(r.headers['set-cookie'] ?? '').split(';')[0];

describe('Testlösenordet', () => {
  it('utan lösenord visas bara lösenordssidan, och API:et svarar inte', async () => {
    const r = await app.inject({ url: '/', headers: { host } });
    expect(r.body).toContain('Testlösenord');
    expect(r.body).not.toContain('appen');
    expect((await app.inject({ url: '/api/me', headers: { host } })).statusCode).toBe(423);
  });
  it('rätt lösenord från vår egen sida släpper in (som Safari skickar det, utan x-nu)', async () => {
    const r = await post('Testgrind2026', { 'sec-fetch-site': 'same-origin', origin: `https://${host}` });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe('/');
    const c = cookieOf(r);
    expect(c).toMatch(/^nu_gate=[a-f0-9]{64}$/);
    expect(String(r.headers['set-cookie'])).toContain('HttpOnly');
    expect((await app.inject({ url: '/', headers: { host, cookie: c } })).body).toBe('appen');
  });
  it('fungerar också i webbläsare som bara skickar Origin', async () => {
    expect(cookieOf(await post('Testgrind2026', { origin: `https://${host}` }))).toMatch(/^nu_gate=/);
  });
  it('fel lösenord släpper inte in', async () => {
    const r = await post('Fellosenord1', { 'sec-fetch-site': 'same-origin' });
    expect(r.statusCode).toBe(303);
    expect(r.headers['set-cookie']).toBeUndefined();
  });
  it('formulär från en annan webbplats stoppas', async () => {
    expect((await post('Testgrind2026', { 'sec-fetch-site': 'cross-site', origin: 'https://ond.exempel' })).statusCode).toBe(403);
    expect((await post('Testgrind2026', { origin: 'https://ond.exempel' })).statusCode).toBe(403);
    expect((await post('Testgrind2026', {})).statusCode).toBe(403);
  });
  it('undantaget gäller bara lösenordsformuläret, inte appens andra anrop', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { host, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, payload: '{}' });
    expect(r.statusCode).toBe(403);
  });
  it('appens namn och ikoner hämtas utan lösenord (för hemskärmen), men inget annat', async () => {
    for (const u of ['/manifest.webmanifest', '/icon-192.png', '/icon-512-maskable.png']) expect((await app.inject({ url: u, headers: { host } })).body).not.toContain('Testlösenord');
    for (const u of ['/sw.js', '/assets/index.js', '/icon-../app.js', '/x/icon-192.png']) expect((await app.inject({ url: u, headers: { host } })).body).toContain('Testlösenord');
  });
  it('inbjudningslänkens del efter # följer med genom lösenordssidan', async () => {
    const js = (await app.inject({ url: '/gate.js', headers: { host } })).body;
    expect(js).toContain("'/__gate'+location.hash");
  });
});
