import { startGallring } from './gallring.js';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import path from 'node:path';
import fstatic from '@fastify/static';
import { buildApp } from './app.js';
import { config } from './config.js';
import { safeEq } from './crypto.js';

const app = buildApp();
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

// Lösenordsskydd för testadressen. Hela sidan, även appens filer, kräver testlösenordet.
const gatePw = config.pilotGatePassword();
const gateToken = gatePw ? createHash('sha256').update('gate:' + gatePw).digest('hex') : '';
const GATE_HTML = `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nyckeluppgifter</title>
<link rel="stylesheet" href="/gate.css"></head><body><form method="post" action="/__gate"><h1>Testversion</h1><label>Testlösenord<input name="pw" type="password" autocomplete="current-password" autofocus></label><button>Öppna</button></form></body></html>`;
const GATE_CSS = `body{background:#101010;color:#f3f0e8;font:19px/1.4 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}form{width:min(420px,90vw)}h1{font-size:32px}
label{display:block;font-weight:600}input{display:block;width:100%;box-sizing:border-box;margin:8px 0 18px;min-height:58px;font-size:21px;padding:10px 14px;border-radius:14px;border:2px solid #b4aea2;background:#1a1918;color:inherit}
button{width:100%;min-height:60px;border-radius:32px;border:0;background:#f3f0e8;color:#101010;font-size:20px;font-weight:700}`;
if (gatePw) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_r, b, done) => done(null, Object.fromEntries(new URLSearchParams(b as string))));
  app.addHook('onRequest', async (req, reply) => {
    const url = req.url.split('?')[0];
    if (url === '/gate.css') return reply.type('text/css').send(GATE_CSS);
    if (url === '/__gate' || url === '/api/health') return;
    const c = req.headers.cookie?.match(/(?:^|;\s*)nu_gate=([a-f0-9]{64})/)?.[1];
    if (c && safeEq(c, gateToken)) return;
    if (url.startsWith('/api/')) return reply.code(423).send({ error: 'Testlösenord krävs.' });
    return reply.code(200).type('text/html').header('Cache-Control', 'no-store').send(GATE_HTML);
  });
  app.post('/__gate', async (req, reply) => {
    const pw = String((req.body as any)?.pw ?? '');
    if (pw && safeEq(createHash('sha256').update('gate:' + pw).digest('hex'), gateToken)) {
      reply.header('Set-Cookie', `nu_gate=${gateToken}; Path=/; Max-Age=${60 * 86400}; HttpOnly; Secure; SameSite=Lax`);
    }
    return reply.redirect('/');
  });
}

app.register(fstatic, { root: dist });
app.setNotFoundHandler((req, reply) => req.url.startsWith('/api/') ? reply.code(404).send({ error: 'Finns inte.' }) : reply.sendFile('index.html'));

const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: process.env.HOST ?? '127.0.0.1' }).then(() => { console.log(`Nyckeluppgifter lyssnar på ${port}`); startGallring(); });
