// Lägger in påhittad testdata på pilotservern och skickar inbjudningar till demokontona.
// Körs en gång av installationen. Gör ingenting om det redan finns kunder.
// Alla demokonton går till ägarens egen e-post med +tillägg, t.ex. namn+styrelse@exempel.se.
import pg from 'pg';
import { createInvite } from '../src/auth.js';
import { closeDb } from '../src/db.js';
import { writeFileSync, rmSync } from 'node:fs';

const url = process.env.OWNER_DATABASE_URL, owner = (process.env.PILOT_OWNER_EMAIL ?? '').trim().toLowerCase();
if (!url || !/^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(owner)) { console.error('OWNER_DATABASE_URL och PILOT_OWNER_EMAIL (utan +) krävs.'); process.exit(1); }
const [local, domain] = owner.split('@');
const plus = (tag: string) => `${local}+${tag}@${domain}`;

const c = new pg.Client({ connectionString: url }); await c.connect();
const q = async (sql: string, p: any[] = []) => (await c.query(sql, p)).rows[0];
const marker = process.env.INVITES_PENDING_FILE ?? '/var/lib/nyckeluppgifter/inbjudningar-saknas';
async function inviteAll(list: [string, string][]) {
  let failed = 0, why = '';
  for (const [id, email] of list) await createInvite(id, email).catch(e => { failed++; why ||= String(e.message); console.error(`Inbjudan till ${email} kunde inte skickas: ${e.message}`); });
  // Markeringsfilen visas på installationssidan, så den får aldrig innehålla adresser.
  if (failed) writeFileSync(marker, `${failed} inbjudningar saknas. ${why.replace(/\S+@\S+/g, '(adress)').slice(0, 200)}\n`); else { rmSync(marker, { force: true }); writeFileSync(marker.replace(/saknas$/, 'skickade'), new Date().toISOString() + '\n'); }
  return failed;
}
if ((await q('select count(*)::int n from customers')).n > 0) {
  // Data finns redan. Skicka bara inbjudningar som inte har gått iväg (t.ex. om e-posten inte var klar vid installationen).
  const pending = (await c.query(`select u.id, u.email from users u
      where u.password_hash is null and u.active and (u.is_owner or u.locksmith_id is not null or exists (select 1 from memberships m where m.user_id = u.id and m.role = 'admin'))
        and not exists (select 1 from login_codes l where l.user_id = u.id and l.purpose = 'invite' and l.used_at is null and l.expires_at > now())`)).rows;
  await c.end();
  const failed = await inviteAll(pending.map(r => [r.id, r.email]));
  console.log(`Det fanns redan data. ${pending.length - failed} inbjudningar skickade.`);
  await closeDb(); process.exit(failed ? 1 : 0);
}

await c.query('begin');
const user = async (email: string, name: string, extra: { owner?: boolean; ls?: string } = {}) =>
  (await q('insert into users (email, name, is_owner, locksmith_id) values ($1,$2,$3,$4) returning id', [email, name, !!extra.owner, extra.ls ?? null])).id;
const L = (await q(`insert into locksmiths (name, email) values ('Demo Lås AB', $1) returning id`, [plus('lassmed')])).id;
const A = (await q(`insert into customers (name, type, address, locksmith_id) values ('Brf Exempelgården','brf','Exempelvägen 4',$1) returning id`, [L])).id;
const C = (await q(`insert into customers (name, type, address, own_locksmith_name, own_locksmith_email) values ('Brf Testhuset','brf','Provgatan 2','Egen låssmed',$1) returning id`, [plus('egenlassmed')])).id;

const ids = {
  owner: await user(owner, 'Ägaren', { owner: true }),
  ls: await user(plus('lassmed'), 'Låssmed Demo', { ls: L }),
  admin: await user(plus('styrelse'), 'Styrelsen Demo'),
  boende: await user(plus('boende'), 'Boende Demo'),
};
const fake = async (name: string) => user(`${name.toLowerCase().replace(/[^a-z]/g, '')}@exempel.invalid`, name);
const r = { eva: await fake('Eva Ekström'), karl: await fake('Karl Björk'), lena: await fake('Lena Holm'), per: await fake('Per Dahl') };

const mem = (cid: string, uid: string, role: string, unit: string | null = null, title: string | null = null) =>
  c.query('insert into memberships (customer_id, user_id, role, unit, title) values ($1,$2,$3,$4,$5)', [cid, uid, role, unit, title]);
await mem(A, ids.admin, 'admin', null, 'Ordförande'); await mem(C, ids.admin, 'admin', null, 'Ordförande');
await mem(A, ids.boende, 'resident', '1101');
await mem(A, r.eva, 'resident', '1102'); await mem(A, r.karl, 'resident', '1201'); await mem(A, r.lena, 'resident', '1202'); await mem(C, r.per, 'resident', '1001');

const sys = async (cid: string, nr: string) => (await q(`insert into lock_systems (customer_id, name, manufacturer, system_number) values ($1,'Huvudsystem','Exempeltillverkare',$2) returning id`, [cid, nr])).id;
const sA = await sys(A, 'DEMO-1001'), sC = await sys(C, 'DEMO-2002');
const key = async (cid: string, s: string, d: string, name: string, orderable: boolean, apt: string | null = null) =>
  (await q('insert into keys (customer_id, system_id, designation, name, resident_orderable, apartment_unit) values ($1,$2,$3,$4,$5,$6) returning id', [cid, s, d, name, orderable, apt])).id;
const k = {
  H: await key(A, sA, 'H', 'Portnyckel', true), T: await key(A, sA, 'T', 'Tvättstuga och förråd', true),
  L1101: await key(A, sA, 'L1101', 'Lägenhet 1101', true, '1101'), L1102: await key(A, sA, 'L1102', 'Lägenhet 1102', true, '1102'),
  L1201: await key(A, sA, 'L1201', 'Lägenhet 1201', true, '1201'), FS: await key(A, sA, 'FS', 'Fastighetsskötare', false),
  CH: await key(C, sC, 'H', 'Portnyckel', true),
};
const cyl = async (cid: string, s: string, d: string, loc: string, keys: string[]) => {
  const id = (await q('insert into cylinders (customer_id, system_id, designation, location) values ($1,$2,$3,$4) returning id', [cid, s, d, loc])).id;
  for (const kid of keys) await c.query('insert into key_cylinders (key_id, cylinder_id, customer_id) values ($1,$2,$3)', [kid, id, cid]);
};
await cyl(A, sA, 'E1', 'Entré Exempelvägen 4', [k.H, k.FS, k.L1101, k.L1102, k.L1201]);
await cyl(A, sA, 'TV', 'Tvättstuga', [k.T, k.FS]);
await cyl(A, sA, 'F1', 'Förråd källare', [k.T, k.FS]);
await cyl(A, sA, '1101', 'Lägenhet 1101', [k.L1101, k.FS]);
await cyl(C, sC, 'E1', 'Entré Provgatan 2', [k.CH]);

let serial: Record<string, number> = {};
const copy = async (cid: string, kid: string, status: string, uid: string | null, name: string | null, unit: string | null) => {
  serial[kid] = (serial[kid] ?? 0) + 1;
  return (await q('insert into key_copies (customer_id, key_id, serial, status, holder_user_id, holder_name, unit) values ($1,$2,$3,$4,$5,$6,$7) returning id',
    [cid, kid, serial[kid], status, uid, name, unit])).id;
};
await copy(A, k.H, 'utlamnad', ids.boende, 'Boende Demo', '1101'); await copy(A, k.L1101, 'utlamnad', ids.boende, 'Boende Demo', '1101');
await copy(A, k.T, 'utlamnad', ids.boende, 'Boende Demo', '1101');
await copy(A, k.H, 'utlamnad', r.eva, 'Eva Ekström', '1102'); await copy(A, k.L1102, 'utlamnad', r.eva, 'Eva Ekström', '1102');
await copy(A, k.H, 'utlamnad', r.karl, 'Karl Björk', '1201'); await copy(A, k.L1201, 'utlamnad', r.karl, 'Karl Björk', '1201');
const lostCopy = await copy(A, k.H, 'rapporterad_borttappad', r.lena, 'Lena Holm', '1202');
await copy(A, k.FS, 'utlamnad', null, 'Fastighetsskötare Demo', null);
for (let i = 0; i < 3; i++) await copy(A, k.H, 'lager', null, null, null);
await copy(C, k.CH, 'utlamnad', r.per, 'Per Dahl', '1001');
await c.query('insert into lost_reports (customer_id, key_copy_id, reported_by, holder_name, unit) values ($1,$2,$3,$4,$5)', [A, lostCopy, r.lena, 'Lena Holm', '1202']);

const order = async (cid: string, by: string, name: string, unit: string, status: string, pickup: string, items: [string, number][]) => {
  const o = (await q(`insert into orders (customer_id, status, created_by, orderer_name, unit, pickup_name, pickup_is_other, decided_by, decided_at)
    values ($1,$2,$3,$4,$5,$6,$7,$8, case when $2 <> 'vantar' then now() end) returning id`,
    [cid, status, by, name, unit, pickup, pickup !== name, status === 'vantar' ? null : ids.admin])).id;
  for (const [kid, n] of items) await c.query('insert into order_items (order_id, customer_id, key_id, key_designation, key_name, system_number, quantity) values ($1,$2,$3,$4,$4,$4,$5)', [o, cid, kid, '-', n]);
};
await order(A, r.eva, 'Eva Ekström', '1102', 'vantar', 'Eva Ekström', [[k.H, 1]]);
await order(A, r.karl, 'Karl Björk', '1201', 'vantar', 'Sara Björk', [[k.L1201, 1], [k.T, 1]]);
await order(A, r.eva, 'Eva Ekström', '1102', 'godkand', 'Eva Ekström', [[k.T, 1]]);
await order(C, r.per, 'Per Dahl', '1001', 'vantar', 'Per Dahl', [[k.CH, 1]]);
await c.query(`insert into locksmith_prices (locksmith_id, item, price_kr) values ($1,'nyckel',450),($1,'lasbyte_cylinder',1200)`, [L]);
await c.query(`insert into security_log (event, detail) values ('account_created', '{"pilotdata": true}')`);
// Allt utom ägaren är påhittat och får användas i demoläget.
await c.query('update users set is_demo = true where id = any($1)', [[ids.ls, ids.admin, ids.boende, ...Object.values(r)]]);
await c.query('update customers set is_demo = true where id = any($1)', [[A, C]]);
await c.query('commit');
await c.end();

const failed = await inviteAll([[ids.owner, owner], [ids.ls, plus('lassmed')], [ids.admin, plus('styrelse')]]);
await closeDb();
if (failed) { console.log('Testdata klar, men inbjudningarna kunde inte skickas. Försöker igen senare.'); process.exit(1); }
console.log(`Testdata klar. Inbjudningar skickade till ${owner}, ${plus('styrelse')} och ${plus('lassmed')}. Boende loggar in med kod till ${plus('boende')}.`);
