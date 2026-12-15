// Lösenordsskydd för testadressen. Hela sidan, även appens filer, kräver testlösenordet.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { safeEq } from './crypto.js';

const GATE_HTML = `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nyckeluppgifter</title>
<link rel="stylesheet" href="/gate.css"><script src="/gate.js" defer></script></head><body><form method="post" action="/__gate"><h1>Testversion</h1><label>Testlösenord<input name="pw" type="password" autocomplete="current-password" autofocus></label><button>Öppna</button></form></body></html>`;
const GATE_CSS = `body{background:#101010;color:#f3f0e8;font:19px/1.4 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}form{width:min(420px,90vw)}h1{font-size:32px}
label{display:block;font-weight:600}input{display:block;width:100%;box-sizing:border-box;margin:8px 0 18px;min-height:58px;font-size:21px;padding:10px 14px;border-radius:14px;border:2px solid #b4aea2;background:#1a1918;color:inherit}
button{width:100%;min-height:60px;border-radius:32px;border:0;background:#f3f0e8;color:#101010;font-size:20px;font-weight:700}`;
// Behåller delen efter # (t.ex. inbjudningslänken) genom lösenordssidan: webbläsaren tar med den till omdirigeringen.
const GATE_JS = `document.querySelector('form').action='/__gate'+location.hash;`;

/** Är det lösenordsformuläret, skickat från vår egen sida? Då behövs inte rubriken x-nu. */
export function isGatePost(req: FastifyRequest): boolean {
  if (req.method !== 'POST' || req.url.split('?')[0] !== '/__gate') return false;
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';
  const origin = req.headers.origin;
  return !!origin && !!req.headers.host && origin === `https://${req.headers.host}`;
}

export function registerGate(app: FastifyInstance, gatePw: string) {
  if (!gatePw) return;
  const gateToken = createHash('sha256').update('gate:' + gatePw).digest('hex');
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_r, b, done) => done(null, Object.fromEntries(new URLSearchParams(b as string))));
  app.addHook('onRequest', async (req, reply) => {
    const url = req.url.split('?')[0];
    if (url === '/gate.css') return reply.type('text/css').send(GATE_CSS);
    if (url === '/gate.js') return reply.type('text/javascript').send(GATE_JS);
    // Appens namn och ikoner är inte hemliga. Telefoner hämtar dem ibland utan kakor när appen läggs på hemskärmen.
    if (url === '/__gate' || url === '/api/health' || url === '/manifest.webmanifest' || /^\/icon-[\w-]+\.png$/.test(url)) return;
    const c = req.headers.cookie?.match(/(?:^|;\s*)nu_gate=([a-f0-9]{64})/)?.[1];
    if (c && safeEq(c, gateToken)) return;
    if (url.startsWith('/api/')) return reply.code(423).send({ error: 'Testlösenord krävs.' });
    return reply.code(200).type('text/html').send(GATE_HTML);
  });
  app.post('/__gate', async (req, reply) => {
    const pw = String((req.body as any)?.pw ?? '');
    if (pw && safeEq(createHash('sha256').update('gate:' + pw).digest('hex'), gateToken)) {
      reply.header('Set-Cookie', `nu_gate=${gateToken}; Path=/; Max-Age=${60 * 86400}; HttpOnly; Secure; SameSite=Lax`);
    }
    return reply.redirect('/', 303);
  });
}
