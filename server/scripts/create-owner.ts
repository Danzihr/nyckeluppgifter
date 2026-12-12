// Skapar ägarkontot på servern. Du skriver själv in e-post, namn och lösenord här i terminalen.
// Lösenordet syns inte när du skriver och sparas bara som hash. Tvåfaktor ställs in vid första inloggningen.
// Körs så här på servern:  OWNER_DATABASE_URL=... npx tsx scripts/create-owner.ts
import pg from 'pg';
import { hash } from '@node-rs/argon2';
import { createInterface } from 'node:readline';

const url = process.env.OWNER_DATABASE_URL;
if (!url) { console.error('OWNER_DATABASE_URL saknas.'); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let muted = false;
const write = (rl as any)._writeToOutput?.bind(rl);
(rl as any)._writeToOutput = (s: string) => { if (!muted) write?.(s); };
const lines = rl[Symbol.asyncIterator]();
async function ask(q: string, hidden = false): Promise<string> {
  process.stdout.write(q); muted = hidden;
  const r = await lines.next();
  muted = false; if (hidden) process.stdout.write('\n');
  return r.done ? '' : String(r.value).trim();
}

const email = (await ask('Din e-post: ')).toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('Det ser inte ut som en e-postadress.'); process.exit(1); }
const name = await ask('Ditt namn: ');
if (!/^[\p{L} '-]{2,80}$/u.test(name)) { console.error('Skriv namnet med bokstäver.'); process.exit(1); }
const pw = await ask('Välj lösenord (minst 12 tecken, syns inte): ', true);
if (pw.length < 12) { console.error('Lösenordet måste ha minst 12 tecken.'); process.exit(1); }
if (await ask('Skriv lösenordet igen: ', true) !== pw) { console.error('Lösenorden är inte lika.'); process.exit(1); }

rl.close();
const c = new pg.Client({ connectionString: url }); await c.connect();
try {
  await c.query('begin');
  if ((await c.query('select 1 from users where lower(email) = $1', [email])).rowCount) throw new Error('Det finns redan ett konto med den e-postadressen.');
  const id = (await c.query('insert into users (email, name, is_owner, password_hash) values ($1,$2,true,$3) returning id', [email, name, await hash(pw)])).rows[0].id;
  await c.query(`insert into security_log (actor_user_id, event, target) values ($1, 'account_created', 'ägare')`, [id]);
  await c.query('commit');
  console.log('Klart. Logga in i appen. Där ställer du in tvåfaktor med din app för engångskoder.');
} catch (e: any) {
  await c.query('rollback'); console.error(e.message); process.exitCode = 1;
} finally { await c.end(); }
