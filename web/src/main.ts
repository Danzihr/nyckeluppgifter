// Nyckeluppgifter – appen. Allt som visas hämtas från servern, som kontrollerar behörigheten vid varje anrop.
// Ingenting om nycklar eller personer sparas i telefonen.
import './style.css';
import qrcode from 'qrcode-generator';
import { parseSchema, looksLikeCode } from './schemaparse';

/* ---------- Grundverktyg ---------- */
type Html = { __h: string };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const raw = (s: string): Html => ({ __h: s });
function h(strings: TemplateStringsArray, ...vals: unknown[]): Html {
  let out = strings[0];
  vals.forEach((v, i) => {
    const s = Array.isArray(v) ? v.map(x => (x && (x as Html).__h !== undefined ? (x as Html).__h : esc(x))).join('')
      : v && (v as Html).__h !== undefined ? (v as Html).__h : v === false || v == null ? '' : esc(v);
    out += s + strings[i + 1];
  });
  return raw(out);
}
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const val = (s: string) => ($(s) as HTMLInputElement)?.value.trim() ?? '';
const first = (n: string) => (n || '').split(' ')[0];
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`;
const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;

const I = (d: string, s = 28) => raw(`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const IC = {
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  key: I('<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/>'),
  lost: I('<circle cx="8" cy="12" r="4"/><path d="M12 12h4"/><path d="M19 9v4M19 16v.5"/>'),
  hand: I('<path d="M4 14h4l3 2h4a2 2 0 0 0 0-4h-3"/><path d="M4 20h12l5-5"/><circle cx="17" cy="6" r="3"/>'),
  chev: I('<path d="m9 5 7 7-7 7"/>', 26),
  back: I('<path d="m15 5-7 7 7 7"/>', 26),
  home: I('<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>', 26),
  list: I('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>', 26),
  people: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>', 26),
  menu: I('<path d="M5 7h14M5 12h14M5 17h14"/>', 26),
  keyNav: I('<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/>', 26),
  check: I('<path d="m5 12 5 5 9-10"/>', 44),
};

/* ---------- Server ---------- */
class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }
/** Om man hinner byta sida medan något hämtas, ritas den gamla sidan inte upp ovanpå den nya. */
class Stale extends Error {}
let navSeq = 0;
async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const seq = navSeq;
  const r = await fetch(url, { method, credentials: 'same-origin', headers: { 'x-nu': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (r.status === 401 && url !== '/api/me' && !url.startsWith('/api/login') && !url.startsWith('/api/totp') && !url.startsWith('/api/invite')) { me = null; go('/logga-in'); throw new ApiError(401, 'Logga in.'); }
  if (!r.ok) throw new ApiError(r.status, j?.error ?? 'Något gick fel. Försök igen.');
  if (method === 'GET' && seq !== navSeq) throw new Stale();
  return j as T;
}

/* ---------- Tillstånd och vyer ---------- */
type Mem = { customer_id: string; customer_name: string; type: string; role: 'admin' | 'resident'; unit: string | null; own_locksmith: boolean };
type Me = { id: string; name: string; email: string; owner: boolean; locksmith: { id: string; name: string } | null; memberships: Mem[]; demo?: boolean };
let me: Me | null = null;
let mode: 'owner' | 'ls' | 'admin' | 'resident' = 'resident';
let mem: Mem | null = null;
let handlers: Record<string, (el: HTMLElement, ev: Event) => void> = {};
const T = () => mem?.type === 'brf' ? { admin: 'Styrelsen', adminLow: 'styrelsen', users: 'Boende' } : { admin: 'Administratören', adminLow: 'administratören', users: 'Användare' };

function chooseMode(pref?: string) {
  if (!me) return;
  const opts: { mode: typeof mode; mem: Mem | null }[] = [];
  if (me.owner) opts.push({ mode: 'owner', mem: null });
  if (me.locksmith) opts.push({ mode: 'ls', mem: null });
  me.memberships.forEach(m => opts.push({ mode: m.role, mem: m }));
  const saved = pref ?? sessionStorage.getItem('nu-view') ?? '';
  const o = opts.find(x => (x.mem ? x.mode + ':' + x.mem.customer_id : x.mode) === saved) ?? opts[0];
  if (!o) return;
  mode = o.mode; mem = o.mem;
  sessionStorage.setItem('nu-view', o.mem ? o.mode + ':' + o.mem.customer_id : o.mode);
}
const viewOptions = () => !me ? [] : [
  ...(me.owner ? [{ id: 'owner', label: 'Ägare' }] : []),
  ...(me.locksmith ? [{ id: 'ls', label: me.locksmith.name }] : []),
  ...me.memberships.map(m => ({ id: m.role + ':' + m.customer_id, label: `${m.customer_name} · ${m.role === 'admin' ? (m.type === 'brf' ? 'Styrelsen' : 'Administratör') : (m.type === 'brf' ? 'Boende' : 'Användare')}` })),
];

function go(path: string) { if (location.hash !== '#' + path) location.hash = path; else route(); }
function toast(t: string) { const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 2600); }

type NavItem = [string, string, Html, number?];
function navFor(): NavItem[] {
  if (mode === 'admin') return [['/', 'Hem', IC.home], ['/nycklar', 'Nycklar', IC.keyNav], ['/mer', 'Mer', IC.menu]];
  if (mode === 'ls') return [['/', 'Inkorg', IC.list], ['/kunder', 'Kunder', IC.people], ['/mer', 'Mer', IC.menu]];
  if (mode === 'owner') return [['/', 'Kunder', IC.people], ['/lassmeder', 'Låssmeder', IC.keyNav], ['/mer', 'Mer', IC.menu]];
  return [['/', 'Hem', IC.home], ['/mer', 'Mer', IC.menu]];
}
/** back: en adress, eller en funktion när föregående steg finns på samma sida (då går Tillbaka alltid ett steg). */
function show(body: Html, opts: { back?: string | (() => void); nav?: boolean; title?: string } = {}, hs: typeof handlers = {}) {
  handlers = hs;
  const head = mode === 'ls' ? me?.locksmith?.name : mode === 'owner' ? 'Nyckeluppgifter' : mem?.customer_name ?? 'Nyckeluppgifter';
  const path = location.hash.slice(1) || '/';
  $('#app').innerHTML = h`${me?.demo ? h`<div class="demobar"><span class="one">Demo: ${me.name}</span><button type="button" data-a="__demoback">Tillbaka till ägaren</button></div>` : ''}<div class="wrap">
    <header class="top">${opts.back ? h`<button class="back" type="button" data-a="__back">${IC.back}Tillbaka</button>` : h`<i class="dot"></i><span>${head}</span>`}</header>
    <main id="main">${body}</main></div>
    ${opts.nav === false || !me ? '' : h`<nav class="bottom" aria-label="Meny"><div class="in">${navFor().map(([p, t, ic, n]) =>
      h`<button type="button" data-go="${p}" ${raw(path === p ? 'aria-current="page"' : '')}>${ic}<span>${t}</span>${n ? h`<span class="n">${n}</span>` : ''}</button>`)}</div></nav>`}`.__h;
  const b = opts.back;
  if (typeof b === 'function') handlers.__back = () => b();
  else if (b) handlers.__back = () => history.length > 1 ? history.back() : go(b);
  document.title = opts.title ? `${opts.title} · Nyckeluppgifter` : 'Nyckeluppgifter';
  const h1 = $('#main h1'); if (h1) { h1.setAttribute('tabindex', '-1'); }
}
document.addEventListener('click', ev => {
  const t = (ev.target as HTMLElement).closest<HTMLElement>('[data-a],[data-go]');
  if (!t) return;
  if (t.dataset.go) { go(t.dataset.go); return; }
  if (t.dataset.a === '__demoback') { demoBack(); return; }
  const fn = handlers[t.dataset.a!];
  if (fn) fn(t, ev);
});
/** Demoläge: tillbaka till ägarens egen inloggning. */
async function demoBack() {
  try { await api('POST', '/api/demo/back'); } catch { /* utloggad: start() visar inloggningen */ }
  sessionStorage.clear(); history.replaceState(null, '', '#/mer'); await start();
}
/** Kör en åtgärd en gång i taget och visar fel tydligt. */
function guard(fn: () => Promise<void>) {
  let busy = false;
  return async () => {
    if (busy) return; busy = true;
    const e = $('#err'); if (e) e.textContent = '';
    try { await fn(); } catch (x) { if (x instanceof Stale) return; const m = x instanceof Error ? x.message : 'Något gick fel.'; const e2 = $('#err'); if (e2) e2.textContent = m; else toast(m); }
    finally { busy = false; }
  };
}
function confirmBox(title: string, lines: string[], ok: string, okClass = 'primary'): Promise<boolean> {
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'dialog'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = h`<div class="box"><h2>${title}</h2>${lines.map(l => h`<p>${l}</p>`)}<div class="stack mt"><button class="btn ${okClass}" type="button" data-r="1">${ok}</button><button class="btn" type="button" data-r="0">Avbryt</button></div></div>`.__h;
    d.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]'); if (b || e.target === d) { d.remove(); res(b?.dataset.r === '1'); } });
    document.body.append(d); (d.querySelector('[data-r="1"]') as HTMLElement).focus();
  });
}
function done(title: string, text: string, back = '/') {
  show(h`<div class="done"><div class="mark">${IC.check}</div><h1>${title}</h1><p>${text}</p><div class="mt"><button class="btn primary" type="button" data-go="${back}">Klar</button></div></div>`, { nav: false });
  ($('.btn.primary') as HTMLElement).focus();
}

/* ---------- Underskrift ---------- */
function sigPad(canvas: HTMLCanvasElement) {
  const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  const g = canvas.getContext('2d')!; g.scale(dpr, dpr); g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = getComputedStyle(document.body).color;
  let drawing = false, has = false;
  const pos = (e: PointerEvent) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  canvas.addEventListener('pointerdown', e => { drawing = true; canvas.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); });
  canvas.addEventListener('pointermove', e => { if (!drawing) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); has = true; });
  canvas.addEventListener('pointerup', () => { drawing = false; });
  return {
    has: () => has,
    clear: () => { g.clearRect(0, 0, canvas.width, canvas.height); has = false; },
    // Sparas som svart på vitt, nedskalad, oavsett ljust eller mörkt läge.
    data: () => {
      const c2 = document.createElement('canvas'); c2.width = 600; c2.height = Math.round(600 * canvas.height / canvas.width);
      const g2 = c2.getContext('2d')!; g2.fillStyle = '#fff'; g2.fillRect(0, 0, c2.width, c2.height);
      g2.filter = 'grayscale(1) brightness(0)'; g2.drawImage(canvas, 0, 0, c2.width, c2.height);
      return c2.toDataURL('image/png');
    },
  };
}

/* =================== Inloggning =================== */
function loginView() {
  show(h`<h1>Logga in</h1>
    <label class="f">E-post<input id="em" type="email" autocomplete="email" inputmode="email"></label>
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="code">Skicka kod</button>
    <button class="btn link mt" type="button" data-a="pw">Jag har lösenord</button>`, { nav: false, title: 'Logga in' }, {
    code: guard(async () => {
      const email = val('#em');
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Skriv din e-postadress.');
      await api('POST', '/api/login/code/request', { email });
      codeView(email);
    }),
    pw: () => passwordView(val('#em')),
  });
  $('#em').focus();
}
function codeView(email: string) {
  show(h`<h1>Skriv koden</h1><p class="mut">Koden har skickats till ${email}.</p>
    <label class="f mt">Kod<input id="cd" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="ok">Logga in</button>
    <button class="btn link mt" type="button" data-a="again">Skicka en ny kod</button>
    <p class="mut mt">Styrelse och låssmed loggar in med lösenord.</p>
    <button class="btn link" type="button" data-a="pw">Jag har lösenord</button>`, { nav: false }, {
    pw: () => passwordView(email),
    ok: guard(async () => { await api('POST', '/api/login/code/verify', { email, code: val('#cd') }); await start(); }),
    again: guard(async () => { await api('POST', '/api/login/code/request', { email }); toast('En ny kod är skickad.'); }),
  });
  $('#cd').focus();
}
function passwordView(email = '') {
  show(h`<h1>Logga in</h1>
    <label class="f">E-post<input id="em" type="email" autocomplete="username" value="${email}"></label>
    <label class="f">Lösenord<input id="pw" type="password" autocomplete="current-password"></label>
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="ok">Fortsätt</button>`, { nav: false }, {
    ok: guard(async () => {
      const r = await api('POST', '/api/login/password', { email: val('#em'), password: ($('#pw') as HTMLInputElement).value });
      r.next === 'totp_setup' ? totpSetupView() : totpView();
    }),
  });
  ($(email ? '#pw' : '#em')).focus();
}
function totpView() {
  show(h`<h1>Engångskod</h1><p class="mut">Öppna appen för engångskoder.</p>
    <label class="f mt">Kod<input id="cd" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="ok">Logga in</button>`, { nav: false }, {
    ok: guard(async () => { await api('POST', '/api/login/totp', { code: val('#cd') }); await start(); }),
  });
  $('#cd').focus();
}
async function totpSetupView() {
  const s = await api('POST', '/api/totp/setup');
  const qr = qrcode(0, 'M'); qr.addData(s.otpauth); qr.make();
  show(h`<h1>Tvåfaktor</h1>
    <p>1. Öppna appen för engångskoder och lägg till ett konto.</p>
    <div class="qr">${raw(qr.createSvgTag({ cellSize: 5, margin: 0, scalable: false }))}</div>
    <details class="more"><summary>Går det inte att skanna?</summary><p>Skriv in den här nyckeln i appen i stället:</p><p class="secret">${s.secret.match(/.{1,4}/g).join(' ')}</p></details>
    <p class="mt">2. Skriv koden som appen visar.</p>
    <label class="f mt">Kod<input id="cd" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="ok">Slå på och logga in</button>`, { nav: false }, {
    ok: guard(async () => { await api('POST', '/api/login/totp', { code: val('#cd') }); await start(); }),
  });
}
function inviteView(token: string) {
  show(h`<h1>Välj lösenord</h1><p class="mut">Minst 12 tecken. Gärna några ord i rad.</p>
    <label class="f mt">Lösenord<input id="p1" type="password" autocomplete="new-password"></label>
    <label class="f">Samma igen<input id="p2" type="password" autocomplete="new-password"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="ok">Fortsätt</button>`, { nav: false }, {
    ok: guard(async () => {
      const a = ($('#p1') as HTMLInputElement).value, b = ($('#p2') as HTMLInputElement).value;
      if (a.length < 12) throw new Error('Lösenordet behöver minst 12 tecken.');
      if (a !== b) throw new Error('Lösenorden är inte likadana.');
      await api('POST', '/api/invite/accept', { token, password: a });
      history.replaceState(null, '', '/#/'); await totpSetupView();
    }),
  });
}

/* =================== Boende =================== */
const STATUS_RES: Record<string, [string, boolean]> = { vantar: ['Väntar på ' + 'godkännande', false], godkand: ['Godkänd, tillverkas', false], klar: ['Klar att hämta', true], nekad: ['Nekad', false], utlamnad: ['Hämtad', false] };
async function residentHome() {
  const cid = mem!.customer_id;
  const orders = await api<any[]>('GET', `/api/c/${cid}/my/orders`);
  const open = orders.filter(o => ['vantar', 'godkand', 'klar'].includes(o.status));
  const what = (o: any) => o.items.map((i: any) => `${i.quantity} ${i.name.toLowerCase()}`).join(', ');
  show(h`<h1>Hej ${first(me!.name)}!</h1>
    ${open.length ? h`<div class="statuses">${open.map(o => h`<div class="status"><i class="${STATUS_RES[o.status][1] ? 'ok' : ''}"></i><span><b>${what(o)}</b>: ${STATUS_RES[o.status][0].toLowerCase()}${o.status === 'klar' && o.pickup_name !== me!.name ? h`. Hämtas av ${o.pickup_name}` : ''}</span></div>`)}</div>` : ''}
    <button class="big" type="button" data-go="/bestall">${IC.plus}Beställ nyckel<span class="chev">${IC.chev}</span></button>
    <button class="big" type="button" data-go="/mina">${IC.key}Mina nycklar<span class="chev">${IC.chev}</span></button>
    <button class="big" type="button" data-go="/tappat">${IC.lost}Jag har tappat en nyckel<span class="chev">${IC.chev}</span></button>`, { title: 'Hem' });
}

/** Bild som visar var märkningen sitter: instansad på nyckelns huvud. */
const KEY_TEMPLATE = raw(`<svg class="keyart" viewBox="0 0 320 150" role="img" aria-label="En nyckel. Märkningen, till exempel H, står instansad på det runda huvudet.">
  <g fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round">
    <path d="M118 52h170l12 10-10 8 10 8-12 10h-24l-6-8-6 8h-10l-6-8-6 8h-10l-6-8-6 8h-10l-6-8-6 8h-74" />
    <circle cx="70" cy="75" r="58" />
    <circle cx="70" cy="75" r="11" />
  </g>
  <text x="70" y="50" text-anchor="middle" class="stamp">H</text>
  <text x="70" y="110" text-anchor="middle" class="stamp2">DEMO 1001</text>
  <circle cx="70" cy="40" r="21" fill="none" class="ring" stroke-width="4" />
  <path d="M95 30c40-22 80-18 110-6" fill="none" class="ring" stroke-width="3" stroke-dasharray="1 7" stroke-linecap="round"/>
  <text x="212" y="26" class="lbl">Märkningen</text>
</svg>`);

async function orderView() {
  const cid = mem!.customer_id;
  const { price } = await api('GET', `/api/c/${cid}/orderable`);
  // Bara nycklar som servern hittade finns här. Det den boende skrev sparas inte.
  const cart: { id: string; designation: string; name: string; n: number }[] = [];
  const st = { other: false, fn: '', en: '', miss: '' };
  const total = () => cart.reduce((a, b) => a + b.n, 0);
  const label = () => cart.map(k => `${k.n} ${k.name.toLowerCase()}`).join(', ');
  const read = () => {
    show(h`<h1>${cart.length ? 'Läs av nästa nyckel' : 'Läs av din nyckel'}</h1>
      <p class="hint">Titta på nyckelns runda huvud. Där står några bokstäver eller siffror.</p>
      ${KEY_TEMPLATE}
      <label class="f mt">Det som står på nyckeln<input id="mk" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Till exempel H"></label>
      ${st.miss ? h`<div class="case"><p><b>Ingen nyckel hittades för ”${st.miss}”.</b></p><p class="mut">Kontrollera att du skrev rätt. Det går bara att beställa nycklar som ${T().adminLow} har gjort beställningsbara.</p></div>` : ''}
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" type="button" data-a="find">Sök nyckel</button>
      <details class="more"><summary>Hittar du ingen märkning?</summary>
        <p>Vänd på nyckeln, märkningen kan stå på baksidan. Skriv bara det korta, till exempel H eller L11.</p>
        <p>Står det inget alls, fråga ${T().adminLow}.</p></details>`, { back: cart.length ? () => list() : '/', nav: false, title: 'Beställ' }, {
      find: guard(async () => {
        const m = val('#mk');
        if (!m) throw new Error('Skriv det som står på nyckeln.');
        if (/[0-9]{5,}/.test(m.replace(/[\s-]/g, ''))) throw new Error('Skriv bara den korta märkningen, inga långa sifferserier.');
        const r = await api('POST', `/api/c/${cid}/key-lookup`, { marking: m });
        if (!r.found) { st.miss = m; read(); return; }
        st.miss = '';
        const have = cart.find(x => x.id === r.key.id);
        if (have) have.n = Math.min(5, have.n + 1); else cart.push({ ...r.key, n: 1 });
        list();
      }),
      back: () => list(),
    });
    const mk = $('#mk') as HTMLInputElement;
    mk.addEventListener('keydown', e => { if (e.key === 'Enter') handlers.find(mk, e); });
  };
  const list = () => {
    show(h`<h1>Din beställning</h1>
      <div class="list">${cart.map(k => h`<div class="item"><span class="code tagc">${k.designation}</span><span class="grow"><b>${k.name}</b></span>
        <span class="qty"><button type="button" data-a="dec" data-k="${k.id}" aria-label="En färre ${k.name}">−</button><b aria-live="polite">${k.n}</b><button type="button" data-a="inc" data-k="${k.id}" aria-label="En till ${k.name}" ${raw(k.n >= 5 ? 'disabled' : '')}>+</button></span></div>`)}</div>
      <button class="btn link mt" type="button" data-a="more">${IC.plus}Lägg till en annan nyckel</button>
      <div class="mt"><button class="btn primary" type="button" data-a="next">Nästa</button></div>`, { back: () => read(), nav: false, title: 'Beställ' }, {
      inc: el => { const k = cart.find(x => x.id === el.dataset.k)!; k.n = Math.min(5, k.n + 1); list(); },
      dec: el => { const i = cart.findIndex(x => x.id === el.dataset.k); cart[i].n--; if (!cart[i].n) cart.splice(i, 1); cart.length ? list() : read(); },
      more: () => read(),
      next: () => who(),
    });
  };
  const keep = () => { if ($('#fn')) { st.fn = val('#fn'); st.en = val('#en'); } };
  const who = () => {
    show(h`<h1>Vem hämtar?</h1>
      <div class="stack"><button class="choice" type="button" data-a="self" aria-pressed="${!st.other}"><span class="radio"></span>Jag</button>
      <button class="choice" type="button" data-a="other" aria-pressed="${st.other}"><span class="radio"></span>Någon annan</button></div>
      ${st.other ? h`<div class="row2 mt"><label class="f">Förnamn<input id="fn" value="${st.fn}" maxlength="40" autocomplete="off" autocapitalize="words"></label>
        <label class="f">Efternamn<input id="en" value="${st.en}" maxlength="40" autocomplete="off" autocapitalize="words"></label></div>
        <p class="hint">Personen visar legitimation när nyckeln hämtas.</p>` : ''}
      <div class="price"><span>${label()}</span>${price != null ? h`<b>ca ${kr(price * total())}</b>` : ''}</div>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" type="button" data-a="send">Skicka till ${T().adminLow}</button>`, { back: () => { keep(); list(); }, nav: false, title: 'Beställ' }, {
      self: () => { keep(); st.other = false; who(); },
      other: () => { keep(); st.other = true; who(); setTimeout(() => $('#fn')?.focus()); },
      send: guard(async () => {
        keep();
        if (st.other && (st.fn.length < 1 || st.en.length < 2)) throw new Error('Skriv för- och efternamn på den som hämtar.');
        if (st.other && /\d/.test(st.fn + st.en)) throw new Error('Skriv bara bokstäver i namnet.');
        const whoName = st.other ? `${st.fn} ${st.en}` : 'du';
        if (!await confirmBox('Skicka beställningen?', [label(), `Hämtas av ${whoName}`], 'Ja, skicka')) return;
        await api('POST', `/api/c/${cid}/orders`, { items: cart.map(k => ({ key_id: k.id, quantity: k.n })), pickup: st.other ? { first: st.fn, last: st.en } : { self: true } });
        done('Skickat!', `${T().admin} får din beställning. Du ser på startsidan när den är klar.`);
      }),
    });
  };
  read();
}

async function myKeysView() {
  const ks = await api<any[]>('GET', `/api/c/${mem!.customer_id}/my/keys`);
  const g = new Map<string, any[]>(); ks.forEach(k => g.set(k.designation, [...(g.get(k.designation) ?? []), k]));
  show(h`<h1>Mina nycklar</h1>${ks.length ? h`<div class="list">${[...g.values()].map(list => {
      const ok = list.filter(x => x.status === 'utlamnad').length, lost = list.length - ok;
      return h`<div class="item"><span class="code tagc">${list[0].designation}</span><span class="grow"><b>${list[0].name}</b>
        <span class="sub">${list.length > 1 ? plural(ok, 'nyckel', 'nycklar') + ' · ' : ''}nummer ${list.map(x => x.serial).join(', ')}</span>
        ${lost ? h`<span class="tag warn">${lost} rapporterad borttappad</span>` : ''}</span></div>`; })}</div>`
    : h`<p>Inga nycklar står på dig. Kontakta ${T().adminLow} om det inte stämmer.</p>`}`, { back: '/', title: 'Mina nycklar' });
}

async function lostView() {
  const ks = (await api<any[]>('GET', `/api/c/${mem!.customer_id}/my/keys`)).filter(k => k.status === 'utlamnad');
  let sel = '';
  const draw = () => show(h`<h1>Vilken nyckel har du tappat?</h1>
    <div class="stack">${ks.map(k => h`<button class="choice" type="button" data-a="pick" data-id="${k.id}" aria-pressed="${sel === k.id}"><span class="radio"></span><span>${k.name}<span class="sub">Nummer ${k.serial}</span></span></button>`)}</div>
    ${ks.length ? '' : h`<p>Inga nycklar står på dig.</p>`}
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="go" ${raw(sel ? '' : 'disabled')}>Rapportera borttappad</button>`, { back: '/', nav: false, title: 'Tappat nyckel' }, {
    pick: el => { sel = el.dataset.id!; draw(); },
    go: guard(async () => {
      const k = ks.find(x => x.id === sel);
      if (!await confirmBox('Rapportera nyckeln som borttappad?', [`${k.name}, nummer ${k.serial}`, 'Nyckeln passar fortfarande i låset tills låset byts.'], 'Ja, rapportera')) return;
      await api('POST', `/api/c/${mem!.customer_id}/lost`, { copy_id: sel });
      done('Rapporterat', `${T().admin} har fått veta och bestämmer om låset ska bytas. Hittar du nyckeln, säg till ${T().adminLow}.`);
    }),
  });
  draw();
}

/* =================== Styrelsen =================== */
async function adminHome() {
  const cid = mem!.customer_id;
  const [orders, lost] = await Promise.all([api<any[]>('GET', `/api/c/${cid}/orders`), api<any[]>('GET', `/api/c/${cid}/lost`)]);
  const what = (o: any) => o.items.map((i: any) => `${i.quantity} ${i.name.toLowerCase()}`).join(', ');
  const wait = orders.filter(o => o.status === 'vantar');
  const openLost = lost.filter(l => !l.decision);
  const own = mem!.own_locksmith;
  const atLs = orders.filter(o => o.status === 'godkand'), ready = orders.filter(o => o.status === 'klar');
  show(h`<h1>Hej ${first(me!.name)}!</h1>
    ${openLost.map(l => h`<div class="case urgent"><p class="urgtag">Brådskande · borttappad nyckel</p>
      <p class="what"><b>${l.holder_name}</b>${l.unit ? ` (${l.unit})` : ''} har tappat ${l.name.toLowerCase()} nummer ${l.serial}.</p>
      ${l.doors ? h`<p class="mut">Passar i ${l.doors} tills låset byts.</p>` : ''}
      <div class="mt"><button class="btn bad-fill" type="button" data-a="lost" data-id="${l.id}">Bestäm om låset ska bytas</button></div></div>`)}
    ${wait.map(o => h`<div class="case"><p class="mut">Vill ha ${o.kind === 'lasbyte' ? 'låsbyte' : 'nyckel'}</p>
      <p class="what"><b>${o.orderer_name}</b>${o.unit ? ` (${o.unit})` : ''}: ${what(o)}</p>
      ${o.pickup_is_other ? h`<p>Hämtas av <b>${o.pickup_name}</b></p>` : ''}
      <div class="row2 mt"><button class="btn ok" type="button" data-a="approve" data-id="${o.id}">Godkänn</button><button class="btn bad" type="button" data-a="deny" data-id="${o.id}">Neka</button></div></div>`)}
    ${own ? [...atLs.map(o => h`<div class="case"><p class="mut">Mejlad till er låssmed</p><p class="what">${what(o)}</p><button class="btn" type="button" data-a="ready" data-id="${o.id}">Klar hos låssmeden</button></div>`),
      ...ready.map(o => h`<div class="case"><p class="tag ok">Klar att hämta</p><p class="what">${what(o)}, hämtas av ${o.pickup_name}</p><button class="btn ok" type="button" data-a="picked" data-id="${o.id}">Registrera som hämtad</button></div>`)]
      : (atLs.length + ready.length ? h`<p class="mut statuses">${plural(atLs.length + ready.length, 'ärende', 'ärenden')} hos låssmeden eller klart att hämta</p>` : '')}
    ${!openLost.length && !wait.length ? h`<div class="statuses"><div class="status"><i></i><span>Inget att godkänna just nu.</span></div></div>` : ''}
    <button class="big" type="button" data-go="/lamna-ut">${IC.hand}Lämna ut nyckel<span class="chev">${IC.chev}</span></button>
    <button class="big" type="button" data-go="/borttappad">${IC.lost}Borttappad nyckel<span class="chev">${IC.chev}</span></button>`, { title: 'Hem' }, {
    approve: guard(async () => {}),
  });
  handlers = {
    approve: async el => { const o = orders.find(x => x.id === el.dataset.id); await approveView(o); },
    deny: guard(async () => {}),
    lost: el => lostDecideView(lost.find(x => x.id === el.dataset.id)),
    ready: async el => { if (!await confirmBox('Är det klart hos låssmeden?', [what(orders.find(x => x.id === el.dataset.id))], 'Ja, klart att hämta')) return;
      await api('POST', `/api/c/${cid}/orders/${el.dataset.id}/ready`); toast('Klart att hämta'); adminHome(); },
    picked: async el => { const o = orders.find(x => x.id === el.dataset.id);
      if (!await confirmBox('Registrera som hämtad?', [what(o), `Hämtad av ${o.pickup_name}`], 'Ja, registrera')) return;
      await api('POST', `/api/c/${cid}/orders/${o.id}/picked-up`); toast('Registrerat'); adminHome(); },
  };
  handlers.deny = async el => {
    const o = orders.find(x => x.id === el.dataset.id);
    if (!await confirmBox('Neka beställningen?', [`${o.orderer_name}: ${what(o)}`], 'Ja, neka', 'bad-fill')) return;
    await api('POST', `/api/c/${cid}/orders/${o.id}/deny`); toast('Beställningen är nekad'); adminHome();
  };
}
async function approveView(o: any) {
  const cid = mem!.customer_id;
  const prices = await api('GET', `/api/c/${cid}/prices`);
  let payer: 'resident' | 'customer' = prices.mode === 'own' ? 'customer' : 'resident';
  const draw = () => show(h`<h1>Godkänn beställningen?</h1>
    <p class="what"><b>${o.orderer_name}</b>${o.unit ? ` (${o.unit})` : ''} vill ha ${o.items.map((i: any) => `${i.quantity} ${i.name.toLowerCase()}`).join(', ')}.</p>
    <div class="list mt"><div class="item"><span class="grow"><span class="mut">Hämtas av</span><b>${o.pickup_name}</b></span>${o.pickup_is_other ? h`<span class="tag">Visar leg</span>` : ''}</div></div>
    ${prices.mode === 'own' ? h`<p class="mt">Föreningen faktureras. ${T().users} betalar ert pris.</p>` : h`<h2>Vem betalar?</h2><div class="stack">
      <button class="choice" type="button" data-a="p" data-v="resident" aria-pressed="${payer === 'resident'}"><span class="radio"></span>Den som hämtar</button>
      <button class="choice" type="button" data-a="p" data-v="customer" aria-pressed="${payer === 'customer'}"><span class="radio"></span>Föreningen, faktura</button></div>`}
    <p class="err" id="err" role="alert"></p>
    <div class="stack"><button class="btn ok" type="button" data-a="ok">Ja, godkänn</button><button class="btn bad" type="button" data-a="no">Neka</button></div>`,
    { back: () => route(), nav: false, title: 'Godkänn' }, {
    p: el => { payer = el.dataset.v as any; draw(); },
    ok: guard(async () => { await api('POST', `/api/c/${cid}/orders/${o.id}/approve`, { payer });
      done('Godkänd', mem!.own_locksmith ? 'Beställningen är mejlad till er låssmed.' : 'Låssmeden har fått beställningen.'); }),
    no: guard(async () => { if (!await confirmBox('Neka beställningen?', [], 'Ja, neka', 'bad-fill')) return;
      await api('POST', `/api/c/${cid}/orders/${o.id}/deny`); done('Nekad', 'Beställningen är nekad.'); }),
  });
  draw();
}
function lostDecideView(l: any) {
  const cid = mem!.customer_id;
  show(h`<h1>Borttappad nyckel</h1>
    <p class="what"><b>${l.name}</b> nummer ${l.serial}<br>${l.holder_name}${l.unit ? ` · ${l.unit}` : ''}</p>
    <p class="mt">Nyckeln passar${l.doors ? ` i ${l.doors}` : ''} tills låset byts.</p>
    <div class="stack mt"><button class="btn primary" type="button" data-a="byt">Beställ låsbyte</button>
    <button class="btn" type="button" data-a="vanta">Byt inte nu</button></div>
    <details class="more"><summary>Vad ska vi välja?</summary>
      <p>En mekanisk nyckel går inte att spärra. Först när cylindrarna är bytta slutar den borttappade nyckeln att passa. Det är säkrast.</p>
      <p>Väljer ni att inte byta nu står nyckeln kvar som rapporterad borttappad, och ni kan beställa låsbyte senare.</p></details>
    <p class="err" id="err" role="alert"></p>`, { back: () => route(), nav: false, title: 'Borttappad nyckel' }, {
    byt: guard(async () => { if (!await confirmBox('Beställ låsbyte?', [`Låset för ${l.name.toLowerCase()} byts. Föreningen faktureras.`], 'Ja, beställ')) return;
      await api('POST', `/api/c/${cid}/lost/${l.id}/decide`, { decision: 'byt' });
      done('Låsbyte beställt', mem!.own_locksmith ? 'Beställningen är mejlad till er låssmed.' : 'Låssmeden har fått beställningen som brådskande.'); }),
    vanta: guard(async () => { await api('POST', `/api/c/${cid}/lost/${l.id}/decide`, { decision: 'vanta' }); done('Sparat', 'Nyckeln står kvar som rapporterad borttappad.'); }),
  });
}

async function adminKeysView(q = '') {
  const cid = mem!.customer_id;
  const reg = await api('GET', `/api/c/${cid}/register`);
  const res = q ? await api<any[]>('GET', `/api/c/${cid}/search?q=${encodeURIComponent(q)}`) : null;
  const count = (kid: string, st: string) => reg.copies.filter((c: any) => c.key_id === kid && c.status === st).length;
  const doors = (k: any) => k.cylinder_ids.map((id: string) => reg.cylinders.find((c: any) => c.id === id)?.location).filter(Boolean).join(', ');
  show(h`<h1>Nycklar</h1>
    <label class="f"><span class="sr">Sök</span><input id="q" type="search" value="${q}" placeholder="Namn eller lägenhet" autocomplete="off"></label>
    ${res ? h`<div class="list">${res.length ? res.map(r => h`<div class="item"><span class="code tagc">${r.designation}</span><span class="grow"><b>${r.holder_name || 'Ingen'}</b><span class="sub">${r.unit ? 'Lgh ' + r.unit + ' · ' : ''}${r.name}, nummer ${r.serial}</span>
      ${r.status === 'rapporterad_borttappad' ? h`<span class="tag warn">Rapporterad borttappad</span>` : ''}</span></div>`) : h`<p class="empty">Ingen träff.</p>`}</div>`
    : h`${reg.systems.map((s: any) => h`<h2>${s.name} <span class="sub inline">System ${s.system_number}</span></h2><div class="list">${reg.keys.filter((k: any) => k.system_id === s.id).map((k: any) =>
      h`<button class="item" type="button" data-a="key" data-id="${k.id}"><span class="code tagc">${k.designation}</span><span class="grow"><b>${k.name}</b>
        <span class="sub">${count(k.id, 'utlamnad')} utlämnade${count(k.id, 'lager') ? ` · ${count(k.id, 'lager')} i förrådet` : ''}</span>${count(k.id, 'rapporterad_borttappad') ? h`<span class="tag warn">${count(k.id, 'rapporterad_borttappad')} rapporterad borttappad</span>` : ''}</span>${IC.chev}</button>`)}</div>`)}
      ${reg.systems.length ? '' : h`<p>Låsschemat är inte inlagt än.</p>`}`}`, { title: 'Nycklar' }, {
    key: el => keyDetail(reg, el.dataset.id!),
  });
  const qi = $('#q') as HTMLInputElement;
  qi.addEventListener('keydown', e => { if (e.key === 'Enter') adminKeysView(qi.value.trim()); });
  qi.addEventListener('search', () => adminKeysView(qi.value.trim()));
  if (q) qi.focus();
}
function keyDetail(reg: any, kid: string) {
  const k = reg.keys.find((x: any) => x.id === kid);
  const cs = reg.copies.filter((c: any) => c.key_id === kid);
  const ST: Record<string, Html> = { lager: h`<span class="mut">I förrådet</span>`, utlamnad: h`Utlämnad`, rapporterad_borttappad: h`<span class="tag warn">Rapporterad borttappad</span>`, aterlamnad: h`<span class="mut">Återlämnad</span>` };
  show(h`<h1>${k.name}</h1>
    <p class="hint">Märkning <span class="code">${k.designation}</span> · passar i ${k.cylinder_ids.map((id: string) => reg.cylinders.find((c: any) => c.id === id)?.location).filter(Boolean).join(', ') || '–'}</p>
    <div class="list mt">${cs.map((c: any) => h`<div class="item"><span class="code tagc">${c.serial}</span><span class="grow"><b>${c.holder_name || ST[c.status]}</b><span class="sub">${c.holder_name ? h`${c.unit ? 'Lgh ' + c.unit + ' · ' : ''}${ST[c.status]}` : ''}</span></span></div>`)}</div>`,
    { back: () => route(), nav: false, title: k.name });
}

async function handoutView() {
  const cid = mem!.customer_id;
  const [reg, people] = await Promise.all([api('GET', `/api/c/${cid}/register`), api<any[]>('GET', `/api/c/${cid}/residents`)]);
  const picked = new Set<string>();
  const st = { name: '', uid: null as string | null, unit: '', leg: false };
  const stock = reg.keys.map((k: any) => ({ k, copies: reg.copies.filter((c: any) => c.key_id === k.id && c.status === 'lager') })).filter((x: any) => x.copies.length);
  const s1 = () => show(h`<h1>Vilka nycklar?</h1>${stock.length ? h`<div class="list">${stock.map(({ k, copies }: any) => {
      const n = copies.filter((c: any) => picked.has(c.id)).length;
      return h`<div class="item"><span class="code tagc">${k.designation}</span><span class="grow"><b>${k.name}</b><span class="sub">${copies.length} i förrådet</span></span>
      <span class="qty"><button type="button" data-a="dec" data-k="${k.id}" aria-label="En färre" ${raw(n ? '' : 'disabled')}>−</button><b>${n}</b><button type="button" data-a="inc" data-k="${k.id}" aria-label="En till" ${raw(n >= copies.length ? 'disabled' : '')}>+</button></span></div>`; })}</div>`
      : h`<p>Det finns inga nycklar i förrådet.</p>`}
    <div class="mt"><button class="btn primary" type="button" data-a="next" ${raw(picked.size ? '' : 'disabled')}>Nästa</button></div>`, { back: '/', nav: false, title: 'Lämna ut' }, {
    inc: el => { const c = stock.find((x: any) => x.k.id === el.dataset.k).copies.find((c: any) => !picked.has(c.id)); if (c) picked.add(c.id); s1(); },
    dec: el => { const c = [...stock.find((x: any) => x.k.id === el.dataset.k).copies].reverse().find((c: any) => picked.has(c.id)); if (c) picked.delete(c.id); s1(); },
    next: () => s2(),
  });
  const keep = () => { if ($('#nm')) st.name = val('#nm'); };
  const s2 = () => {
    show(h`<h1>Vem får nycklarna?</h1>
      <label class="f">Välj ${T().users.toLowerCase()}<select id="who"><option value="">Någon annan</option>${people.filter(p => p.role === 'resident').map(p => h`<option value="${p.id}" ${raw(st.uid === p.id ? 'selected' : '')}>${p.name}${p.unit ? ' · ' + p.unit : ''}</option>`)}</select></label>
      <label class="f">Namn<input id="nm" value="${st.name}" autocomplete="off" maxlength="80"></label>
      <button class="choice check" type="button" data-a="leg" aria-pressed="${st.leg}"><span class="radio"></span>Jag har sett legitimationen</button>
      <h2>Skriv under här</h2><canvas class="sig" id="sig" aria-label="Rita din namnteckning med fingret"></canvas>
      <button class="btn link" type="button" data-a="clr">Sudda</button>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" type="button" data-a="save">Klar, spara kvittens</button>`, { back: () => { keep(); s1(); }, nav: false, title: 'Lämna ut' }, {
      leg: () => { if (pad.has()) { $('#err').textContent = 'Sudda underskriften först om du vill ändra.'; return; } keep(); st.leg = !st.leg; s2(); },
      clr: () => pad.clear(),
      save: guard(async () => {
        keep();
        if (st.name.length < 3) throw new Error('Skriv mottagarens för- och efternamn.');
        if (!st.leg) throw new Error('Bocka i att du har sett legitimationen.');
        if (!pad.has()) throw new Error('Mottagaren behöver skriva under.');
        if (!await confirmBox('Spara kvittensen?', [`${plural(picked.size, 'nyckel', 'nycklar')} till ${st.name}`, 'Legitimation kontrollerad'], 'Ja, spara')) return;
        const r = await api('POST', `/api/c/${cid}/handout`, { copy_ids: [...picked], recipient_name: st.name, holder_user_id: st.uid, unit: st.unit || undefined, id_checked: true, signature: pad.data() });
        done('Utlämnad', `${r.items}. Kvittensen är sparad.`);
      }),
    });
    const pad = sigPad($('#sig') as HTMLCanvasElement);
    ($('#who') as HTMLSelectElement).addEventListener('change', e => {
      const p = people.find(x => x.id === (e.target as HTMLSelectElement).value);
      st.uid = p?.id ?? null; st.unit = p?.unit ?? ''; if (p) st.name = p.name; s2();
    });
  };
  s1();
}

async function adminLostPick() {
  const cid = mem!.customer_id;
  const reg = await api('GET', `/api/c/${cid}/register`);
  const out = reg.copies.filter((c: any) => c.status === 'utlamnad');
  let q = '';
  const draw = () => {
    const ql = q.toLowerCase();
    const list = out.filter((c: any) => !ql || (c.holder_name ?? '').toLowerCase().includes(ql) || (c.unit ?? '').toLowerCase().includes(ql)).slice(0, 60);
    show(h`<h1>Vems nyckel är borttappad?</h1>
      <label class="f"><span class="sr">Sök</span><input id="q" type="search" value="${q}" placeholder="Sök namn eller lägenhet" autocomplete="off"></label>
      <div class="list">${list.map((c: any) => { const k = reg.keys.find((x: any) => x.id === c.key_id);
        return h`<button class="item" type="button" data-a="pick" data-id="${c.id}"><span class="code tagc">${k.designation}</span><span class="grow"><b>${c.holder_name}</b><span class="sub">${c.unit ? 'Lgh ' + c.unit + ' · ' : ''}${k.name}, nummer ${c.serial}</span></span>${IC.chev}</button>`; })}</div>
      <p class="err" id="err" role="alert"></p>`, { back: '/', nav: false, title: 'Borttappad nyckel' }, {
      pick: guard(async () => {}),
    });
    handlers.pick = async el => {
      const c = out.find((x: any) => x.id === el.dataset.id); const k = reg.keys.find((x: any) => x.id === c.key_id);
      if (!await confirmBox('Rapportera som borttappad?', [`${c.holder_name}: ${k.name} nummer ${c.serial}`, 'Nyckeln passar fortfarande i låset tills låset byts.'], 'Ja, rapportera')) return;
      try { await api('POST', `/api/c/${cid}/lost-for`, { copy_id: c.id }); go('/'); toast('Rapporterad borttappad'); } catch (e: any) { toast(e.message); }
    };
    const qi = $('#q') as HTMLInputElement; qi.addEventListener('input', () => { q = qi.value; const p = qi.selectionStart; draw(); const n = $('#q') as HTMLInputElement; n.focus(); n.setSelectionRange(p, p); });
  };
  draw();
}

async function priceView() {
  const cid = mem!.customer_id;
  const p = await api('GET', `/api/c/${cid}/prices`);
  let m = p.mode as 'locksmith' | 'own';
  const lsKey = p.locksmith.find((x: any) => x.item === 'nyckel')?.price_kr;
  const own = p.own.find((x: any) => x.item === 'nyckel')?.price_kr ?? lsKey ?? '';
  const draw = () => show(h`<h1>Pris till ${T().users.toLowerCase()}</h1>
    <div class="stack"><button class="choice" type="button" data-a="m" data-v="locksmith" aria-pressed="${m === 'locksmith'}"><span class="radio"></span>Låssmedens pris</button>
    <button class="choice" type="button" data-a="m" data-v="own" aria-pressed="${m === 'own'}"><span class="radio"></span>Eget pris</button></div>
    <div class="list mt"><div class="item"><span class="grow">Låssmedens pris per nyckel</span><b>${lsKey != null ? kr(lsKey) : 'Inte inlagt'}</b></div></div>
    ${m === 'own' ? h`<label class="f mt">Ert pris per nyckel, kr<input id="own" inputmode="numeric" value="${own}" maxlength="6"></label><p>Med eget pris faktureras föreningen av låssmeden.</p>` : ''}
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="save">Spara</button>`, { back: '/mer', nav: false, title: 'Pris' }, {
    m: el => { m = el.dataset.v as any; draw(); },
    save: guard(async () => {
      const v = m === 'own' ? parseInt(val('#own').replace(/\D/g, ''), 10) : undefined;
      if (m === 'own' && !(v! >= 0)) throw new Error('Skriv priset i hela kronor.');
      await api('PUT', `/api/c/${cid}/prices`, { mode: m, own: m === 'own' ? { nyckel: v } : undefined }); toast('Sparat'); go('/mer');
    }),
  });
  draw();
}
async function residentsView() {
  const cid = mem!.customer_id;
  const people = await api<any[]>('GET', `/api/c/${cid}/residents`);
  show(h`<h1>${T().users}</h1><div class="list">${people.map(p => h`<div class="item"><span class="grow"><b>${p.name}</b>${p.unit ?? ''}${p.role === 'admin' ? ` · ${T().admin}` : ''}</span></div>`)}</div>
    <details class="more"><summary>Lägg till ${T().users.toLowerCase()}</summary>
    <label class="f">Namn<input id="nm" autocomplete="off" maxlength="80"></label>
    <label class="f">E-post<input id="em" type="email" autocomplete="off"></label>
    <label class="f">Lägenhet<input id="un" autocomplete="off" maxlength="20"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="add">Lägg till</button></details>`, { back: '/mer', nav: false, title: T().users }, {
    add: guard(async () => { await api('POST', `/api/c/${cid}/residents`, { name: val('#nm'), email: val('#em'), unit: val('#un') }); toast('Tillagd'); residentsView(); }),
  });
}
async function receiptsView() {
  const r = await api<any[]>('GET', `/api/c/${mem!.customer_id}/receipts`);
  show(h`<h1>Kvittenser</h1><div class="list">${r.map(x => h`<div class="item"><span class="grow"><b>${x.recipient_name}</b>${x.items}<br><span class="mut">${x.created_at.slice(0, 10)} · leg kontrollerad av ${x.id_checked_by_name}</span></span></div>`)}</div>
    ${r.length ? '' : h`<p>Inga kvittenser än.</p>`}`, { back: '/mer', nav: false, title: 'Kvittenser' });
}


/* =================== Låsschemat (låssmeden, ägaren, eller kunden utan ansluten låssmed) =================== */
// Här finns aldrig någon uppgift om vem som har vilken nyckel. Servern och databasen kontrollerar vem som får ändra.
const schemaTab: Record<string, 'doors' | 'keys' | 'paste'> = {};
async function schemaView(cid: string, sysId?: string) {
  const s = await api('GET', `/api/c/${cid}/schema`);
  const back = mode === 'owner' ? `/kund/${cid}` : mode === 'ls' ? `/kund/${cid}` : '/mer';
  if (!s.systems.length) return newSystemView(cid, back, true);
  const sys = s.systems.find((x: any) => x.id === sysId) ?? s.systems[0];
  const tab = schemaTab[cid] ??= 'keys';
  const doors = s.cylinders.filter((c: any) => c.system_id === sys.id);
  const keys = s.keys.filter((k: any) => k.system_id === sys.id);
  const loc = (id: string) => doors.find((d: any) => d.id === id);
  const tabs = h`<div class="seg" role="tablist">${([['keys', `Nycklar · ${keys.length}`], ['doors', `Dörrar · ${doors.length}`], ['paste', 'Klistra in']] as const).map(([v, t]) =>
    h`<button type="button" role="tab" data-a="tab" data-v="${v}" aria-selected="${tab === v}">${t}</button>`)}</div>`;
  const body = tab === 'doors' ? h`
      <div class="list">${doors.map((d: any) => h`<button class="item" type="button" data-a="door" data-id="${d.id}"><span class="code tagc">${d.designation}</span><span class="grow">${d.location}</span>${IC.chev}</button>`)}</div>
      ${doors.length ? '' : h`<p class="empty">Inga dörrar än. Börja med dörrarna, sedan nycklarna.</p>`}
      <button class="big mt" type="button" data-a="newdoor">${IC.plus}Ny dörr</button>`
    : tab === 'keys' ? h`
      <div class="list">${keys.map((k: any) => h`<button class="item" type="button" data-a="key" data-id="${k.id}"><span class="code tagc">${k.designation}</span>
        <span class="grow"><b>${k.name}</b><span class="sub">${k.cylinder_ids.length ? 'Passar i ' + k.cylinder_ids.map((id: string) => loc(id)?.designation).filter(Boolean).sort().join(', ') : 'Inga dörrar valda'}</span>${k.resident_orderable ? h`<span class="sub">Boende kan beställa</span>` : ''}</span>${IC.chev}</button>`)}</div>
      ${keys.length ? '' : h`<p class="empty">Inga nycklar än.</p>`}
      <button class="big mt" type="button" data-a="newkey">${IC.plus}Ny nyckel</button>`
    : h`<p class="hint">Kopiera låsschemat från ert låsprogram eller Excel och klistra in här. Du ser exakt vad som sparas innan något sparas.</p>
      <label class="f"><span class="sr">Låsschema</span><textarea id="paste" rows="8" spellcheck="false" autocomplete="off" placeholder="Klistra in här"></textarea></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" type="button" data-a="preview">Visa vad som sparas</button>
      <details class="more"><summary>Hur ska det se ut?</summary>
        <p>Som en tabell: första raden är dörrarnas märkning. Sedan en rad per nyckel med märkning, namn och ett X där nyckeln passar.</p>
        <pre class="ex">Nyckel  Namn         E1  TV
H       Portnyckel   X
T       Tvättstuga       X</pre>
        <p>Eller som listor under rubrikerna Dörrar och Nycklar, med semikolon mellan delarna:</p>
        <pre class="ex">Dörrar
E1; Entré
Nycklar
H; Portnyckel; E1</pre>
        <p>Koder hör aldrig hemma här. Rader med fem siffror i rad eller fler används inte.</p></details>`;
  show(h`<h1>Låsschema</h1>
    <div class="sysrow"><span class="grow"><b>${sys.name}</b><span class="sub">${sys.manufacturer ? sys.manufacturer + ' · ' : ''}System ${sys.system_number}</span></span>
      ${s.systems.length > 1 ? h`<select id="sys" aria-label="Välj låssystem">${s.systems.map((x: any) => h`<option value="${x.id}" ${raw(x.id === sys.id ? 'selected' : '')}>${x.name}</option>`)}</select>` : ''}</div>
    ${tabs}${body}
    <details class="more"><summary>Fler låssystem</summary><p>Har kunden flera låssystem lägger du till dem här.</p>
      <button class="btn" type="button" data-a="newsys">Lägg till låssystem</button></details>`, { back, nav: false, title: 'Låsschema' }, {
    tab: el => { schemaTab[cid] = el.dataset.v as any; schemaView(cid, sys.id); },
    newdoor: () => doorEdit(cid, sys, null),
    door: el => doorEdit(cid, sys, doors.find((d: any) => d.id === el.dataset.id)),
    newkey: () => keyEdit(cid, sys, doors, null),
    key: el => keyEdit(cid, sys, doors, keys.find((k: any) => k.id === el.dataset.id)),
    newsys: () => newSystemView(cid, back, false),
    preview: guard(async () => {
      const text = ($('#paste') as HTMLTextAreaElement).value;
      if (!text.trim()) throw new Error('Klistra in schemat först.');
      pastePreview(cid, sys, parseSchema(text), doors);
    }),
  });
  ($('#sys') as HTMLSelectElement | null)?.addEventListener('change', e => schemaView(cid, (e.target as HTMLSelectElement).value));
}
function newSystemView(cid: string, back: string, first: boolean) {
  show(h`<h1>${first ? 'Lägg in låsschemat' : 'Nytt låssystem'}</h1>
    ${first ? h`<p class="hint">Först låssystemet. Numret står i låsschemat och ofta på nycklarna.</p>` : ''}
    <label class="f">Systemnummer<input id="snr" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
    <label class="f">Fabrikat <span class="mut">(valfritt)</span><input id="sf" maxlength="40" autocomplete="off"></label>
    <details class="more"><summary>Namn på systemet</summary><label class="f">Namn<input id="sn" value="Huvudsystem" maxlength="60"></label></details>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="s">Fortsätt</button>`, { back: first ? back : () => schemaView(cid), nav: false, title: 'Låssystem' }, {
    s: guard(async () => {
      if (looksLikeCode(val('#sf')) || looksLikeCode(val('#sn') || '')) throw new Error('Skriv aldrig koder, bara namn.');
      const r = await api('POST', `/api/c/${cid}/schema/systems`, { name: val('#sn') || 'Huvudsystem', system_number: val('#snr'), manufacturer: val('#sf') || undefined });
      schemaTab[cid] = 'doors'; go(`/schema/${cid}`); if (r) toast('Låssystemet är tillagt');
    }),
  });
  $('#snr').focus();
}
function doorEdit(cid: string, sys: any, d: any | null) {
  show(h`<h1>${d ? 'Dörr ' + d.designation : 'Ny dörr'}</h1>
    ${d ? '' : h`<label class="f">Märkning<input id="dd" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Till exempel E1"></label>`}
    <label class="f">Var sitter den?<input id="dl" maxlength="60" value="${d?.location ?? ''}" autocomplete="off" placeholder="Till exempel Entré Storgatan 4"></label>
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="s">Spara</button>
    ${d ? h`<details class="more"><summary>Ta bort dörren</summary><p>Dörren tas bort ur schemat. Nycklarna finns kvar.</p><button class="btn bad" type="button" data-a="del">Ta bort ${d.designation}</button></details>` : ''}`,
    { back: () => schemaView(cid, sys.id), nav: false, title: 'Dörr' }, {
    s: guard(async () => {
      if (looksLikeCode(val('#dl'))) throw new Error('Skriv aldrig koder, bara var dörren sitter.');
      if (d) await api('PATCH', `/api/c/${cid}/schema/cylinders/${d.id}`, { location: val('#dl') });
      else await api('POST', `/api/c/${cid}/schema/cylinders`, { system_id: sys.id, designation: val('#dd'), location: val('#dl') });
      toast('Sparat'); schemaView(cid, sys.id);
    }),
    del: guard(async () => {
      if (!await confirmBox(`Ta bort dörr ${d.designation}?`, [d.location], 'Ja, ta bort', 'bad-fill')) return;
      await api('DELETE', `/api/c/${cid}/schema/cylinders/${d.id}`); toast('Borttagen'); schemaView(cid, sys.id);
    }),
  });
  $(d ? '#dl' : '#dd').focus();
}
function keyEdit(cid: string, sys: any, doors: any[], k: any | null) {
  const sel = new Set<string>(k?.cylinder_ids ?? []);
  let ro = k?.resident_orderable ?? false;
  const st = { d: '', n: k?.name ?? '', a: k?.apartment_unit ?? '' };
  const keep = () => { if ($('#kn')) { st.n = val('#kn'); st.a = val('#ka'); if ($('#kd')) st.d = val('#kd'); } };
  const draw = () => show(h`<h1>${k ? k.name : 'Ny nyckel'}</h1>${k ? h`<p class="hint">Märkning <span class="code">${k.designation}</span></p>` : ''}
    ${k ? '' : h`<label class="f">Märkning<input id="kd" maxlength="8" value="${st.d}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Till exempel H"></label>`}
    <label class="f">Namn<input id="kn" maxlength="60" value="${st.n}" autocomplete="off" placeholder="Till exempel Portnyckel"></label>
    <h2>Passar i</h2>
    ${doors.length ? h`<div class="stack">${doors.map(d => h`<button class="choice check" type="button" data-a="tc" data-id="${d.id}" aria-pressed="${sel.has(d.id)}"><span class="radio"></span><span><span class="code">${d.designation}</span> ${d.location}</span></button>`)}</div>`
      : h`<p class="empty">Lägg in dörrarna först, så kan du bocka i dem här.</p>`}
    <h2>Beställning</h2>
    <button class="choice check" type="button" data-a="ro" aria-pressed="${ro}"><span class="radio"></span>Boende kan beställa den här nyckeln</button>
    <details class="more" ${raw(st.a ? 'open' : '')}><summary>Bara för en lägenhet</summary>
      <p>Skriv lägenhetens nummer om bara de som bor där ska kunna beställa nyckeln.</p>
      <label class="f">Lägenhet<input id="ka" maxlength="20" value="${st.a}" autocomplete="off"></label></details>
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="s">Spara</button>
    ${k ? h`<details class="more"><summary>Ta bort nyckeln</summary><p>Går bara om nyckeln aldrig har lämnats ut eller beställts.</p><button class="btn bad" type="button" data-a="del">Ta bort ${k.designation}</button></details>` : ''}`,
    { back: () => schemaView(cid, sys.id), nav: false, title: 'Nyckel' }, {
    tc: el => { keep(); const id = el.dataset.id!; sel.has(id) ? sel.delete(id) : sel.add(id); draw(); },
    ro: () => { keep(); ro = !ro; draw(); },
    s: guard(async () => {
      keep();
      if (looksLikeCode(st.n) || looksLikeCode(st.a)) throw new Error('Skriv aldrig koder, bara namn.');
      const body = { name: st.n, apartment_unit: st.a || undefined, resident_orderable: ro, cylinder_ids: [...sel] };
      if (k) await api('PATCH', `/api/c/${cid}/schema/keys/${k.id}`, body);
      else await api('POST', `/api/c/${cid}/schema/keys`, { ...body, system_id: sys.id, designation: st.d });
      toast('Sparat'); schemaView(cid, sys.id);
    }),
    del: guard(async () => {
      if (!await confirmBox(`Ta bort nyckel ${k.designation}?`, [k.name], 'Ja, ta bort', 'bad-fill')) return;
      await api('DELETE', `/api/c/${cid}/schema/keys/${k.id}`); toast('Borttagen'); schemaView(cid, sys.id);
    }),
  });
  draw();
}
function pastePreview(cid: string, sys: any, p: ReturnType<typeof parseSchema>, existing: any[]) {
  const have = new Set(existing.map((d: any) => d.designation.toUpperCase()));
  const same = (d: { designation: string; location: string }) => existing.some((x: any) => x.designation.toUpperCase() === d.designation.toUpperCase() && x.location === d.location);
  const known = new Set([...have, ...p.doors.map(d => d.designation.toUpperCase())]);
  const missing = p.keys.flatMap(k => k.doors.filter(d => !known.has(d.toUpperCase())).map(d => `${k.designation}: ${d}`));
  show(h`<h1>Det här sparas</h1>
    <p class="hint">${plural(p.doors.length, 'dörr', 'dörrar')} och ${plural(p.keys.length, 'nyckel', 'nycklar')} i ${sys.name}. Inget annat.</p>
    ${p.skipped.length ? h`<div class="case"><p><b>${plural(p.skipped.length, 'rad används inte', 'rader används inte')}</b></p>${p.skipped.map(x => h`<p class="mut">Rad ${x.line}: ${x.why}</p>`)}</div>` : ''}
    ${missing.length ? h`<div class="case"><p><b>Dörrar som saknas</b></p><p class="mut">${missing.join(', ')}. Lägg till dem i tabellen först.</p></div>` : ''}
    ${p.doors.length ? h`<h2>Dörrar</h2><div class="list">${p.doors.map(d => h`<div class="item"><span class="code tagc">${d.designation}</span><span class="grow">${d.location}</span><span class="sub">${!have.has(d.designation.toUpperCase()) ? 'ny' : same(d) ? 'finns redan' : 'ändras'}</span></div>`)}</div>` : ''}
    ${p.keys.length ? h`<h2>Nycklar</h2><div class="list">${p.keys.map(k => h`<div class="item"><span class="code tagc">${k.designation}</span><span class="grow"><b>${k.name}</b><span class="sub">${k.doors.join(' · ') || 'Dörrarna ändras inte'}</span></span></div>`)}</div>` : ''}
    <p class="err" id="err" role="alert"></p>
    <div class="stack mt"><button class="btn primary" type="button" data-a="save" ${raw(!missing.length && (p.doors.length || p.keys.length) ? '' : 'disabled')}>Spara</button>
    <button class="btn" type="button" data-a="cancel">Ändra inklistringen</button></div>`, { back: () => schemaView(cid, sys.id), nav: false, title: 'Klistra in' }, {
    cancel: () => schemaView(cid, sys.id),
    save: guard(async () => {
      const r = await api('POST', `/api/c/${cid}/schema/import`, { system_id: sys.id, doors: p.doors, keys: p.keys });
      schemaTab[cid] = 'keys';
      done('Låsschemat är sparat', `${plural(r.new_doors, 'ny dörr', 'nya dörrar')} och ${plural(r.new_keys, 'ny nyckel', 'nya nycklar')}.`, `/schema/${cid}`);
    }),
  });
}

/* =================== Låssmeden =================== */
async function lsHome(q = '') {
  const orders = await api<any[]>('GET', `/api/ls/orders${q ? '?q=' + encodeURIComponent(q) : ''}`);
  const todo = orders.filter(o => o.status === 'godkand'), ready = orders.filter(o => o.status === 'klar');
  const card = (o: any, btn: Html) => h`<div class="case ${o.kind === 'lasbyte' ? 'urgent' : ''}">
    ${o.kind === 'lasbyte' ? h`<p class="urgtag">Brådskande · låsbyte efter borttappad nyckel</p>` : ''}
    <p class="mut"><b>${o.customer_name}</b> · nr ${o.number}</p>
    <p class="what">${o.items.map((i: any) => h`${i.quantity} st <span class="code">${i.designation}</span> ${i.name}<br>`)}</p>
    <p>${o.kind === 'lasbyte' ? 'Kontakt' : 'Hämtas av'}: <b>${o.pickup_name}</b>${o.pickup_is_other ? h` · <span class="tag">Kontrollera leg</span>` : ''}</p>
    <p class="mut">System ${[...new Set(o.items.map((i: any) => i.system_number))].join(', ')} · ${o.payer === 'customer' ? 'faktura till kunden' : 'betalas av den som hämtar'}</p>
    <div class="mt">${btn}</div></div>`;
  show(h`<h1>Inkorg</h1>
    <label class="f"><span class="sr">Sök</span><input id="q" type="search" value="${q}" placeholder="Kund eller namn" autocomplete="off"></label>
    <h2>Att göra</h2>${todo.length ? todo.map(o => card(o, h`<button class="btn primary" type="button" data-a="ready" data-id="${o.id}">${o.kind === 'lasbyte' ? 'Klart att montera' : 'Klar att hämta'}</button>`)) : h`<p class="mut">Inget att göra.</p>`}
    <h2>Klart att lämna ut</h2>${ready.length ? ready.map(o => card(o, h`<button class="btn ok" type="button" data-a="hand" data-id="${o.id}">${o.kind === 'lasbyte' ? 'Monterat, kvittera' : 'Lämna ut och kvittera'}</button>`)) : h`<p class="mut">Inget väntar.</p>`}`,
    { title: 'Inkorg' }, {
    ready: guard(async () => {}),
    hand: el => lsHandoutView(orders.find(o => o.id === el.dataset.id)),
  });
  handlers.ready = async el => { try { await api('POST', `/api/ls/orders/${el.dataset.id}/ready`); toast('Markerad som klar'); lsHome(q); } catch (e: any) { toast(e.message); } };
  const qi = $('#q') as HTMLInputElement; qi.addEventListener('keydown', e => { if (e.key === 'Enter') lsHome(qi.value.trim()); });
  qi.addEventListener('search', () => lsHome(qi.value.trim()));
}
function lsHandoutView(o: any) {
  let leg = false;
  const draw = () => {
    show(h`<h1>Kvittera ut</h1><p class="mut">${o.customer_name} · nr ${o.number}</p>
      <div class="list mt">${o.items.map((i: any) => h`<div class="item"><span class="grow">${i.quantity} st <span class="code">${i.designation}</span> ${i.name}</span></div>`)}</div>
      <label class="f mt">Mottagare<input id="nm" value="${o.pickup_name}" readonly></label>
      <button class="choice check" type="button" data-a="leg" aria-pressed="${leg}"><span class="radio"></span>Leg kontrollerat: ${o.pickup_name}</button>
      <p class="mut mt">Bara ${o.pickup_name} får hämta. Visar någon annan legitimation, lämna inte ut.</p>
      <h2>Mottagarens underskrift</h2><canvas class="sig" id="sig" aria-label="Underskrift"></canvas>
      <button class="btn link" type="button" data-a="clr">Sudda</button>
      <p class="err" id="err" role="alert"></p><button class="btn ok" type="button" data-a="save">Klar, spara kvittens</button>`, { back: () => route(), nav: false, title: 'Kvittera' }, {
      leg: () => { if (pad.has()) { $('#err').textContent = 'Sudda underskriften först om du vill ändra.'; return; } leg = !leg; draw(); },
      clr: () => pad.clear(),
      save: guard(async () => {
        if (!leg) throw new Error(`Kontrollera leg på ${o.pickup_name} och bocka i.`);
        if (!pad.has()) throw new Error('Mottagaren behöver skriva under.');
        await api('POST', `/api/ls/orders/${o.id}/handout`, { recipient_name: o.pickup_name, id_checked: true, signature: pad.data() });
        done('Kvittensen är sparad', 'Kunden ser kvittensen i sitt register.');
      }),
    });
    const pad = sigPad($('#sig') as HTMLCanvasElement);
  };
  draw();
}
async function lsCustomersView() {
  const cs = await api<any[]>('GET', '/api/ls/customers');
  show(h`<h1>Kunder</h1><div class="list">${cs.map(c => h`<button class="item" type="button" data-go="/kund/${c.id}"><span class="grow"><b>${c.name}</b>
    <span class="sub">${c.systems.map((s: any) => `System ${s.system_number}`).join(', ') || 'Låsschemat saknas'}</span></span>${IC.chev}</button>`)}</div>
    ${cs.length ? '' : h`<p class="empty">Inga kunder än.</p>`}`, { title: 'Kunder' });
}
async function lsCustomerView(cid: string) {
  const c = (await api<any[]>('GET', '/api/ls/customers')).find(x => x.id === cid);
  if (!c) return go('/kunder');
  show(h`<h1>${c.name}</h1>
    <button class="big" type="button" data-go="/schema/${cid}">${IC.list}Låsschema<span class="chev">${IC.chev}</span></button>
    <h2>Kontakt</h2><div class="list">${c.admins.map((a: any) => h`<div class="item"><span class="grow"><b>${a.name}</b><span class="sub one">${a.email}</span>${a.phone ? h`<span class="sub">${a.phone}</span>` : ''}</span></div>`)}</div>
    ${c.admins.length ? '' : h`<p class="empty">Inget adminkonto än.</p>`}`, { back: '/kunder', nav: false, title: c.name });
}
async function lsPricesView() {
  const p = await api<any[]>('GET', '/api/ls/prices');
  const get = (i: string) => p.find(x => x.item === i)?.price_kr ?? '';
  show(h`<h1>Era priser</h1><label class="f">Nyckel, kr<input id="k" inputmode="numeric" value="${get('nyckel')}"></label>
    <label class="f">Låsbyte per cylinder, kr<input id="c" inputmode="numeric" value="${get('lasbyte_cylinder')}"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="s">Spara</button>`, { back: '/mer', nav: false, title: 'Priser' }, {
    s: guard(async () => { await api('PUT', '/api/ls/prices', { nyckel: +val('#k') || 0, lasbyte_cylinder: +val('#c') || 0 }); toast('Sparat'); go('/mer'); }),
  });
}

/* =================== Ägaren =================== */
async function ownerHome() {
  const o = await api('GET', '/api/owner/overview');
  show(h`<h1>Kunder</h1><button class="big fill" type="button" data-go="/ny-kund">${IC.plus}Ny kund</button>
    <div class="list">${o.customers.map((c: any) => h`<button class="item" type="button" data-go="/kund/${c.id}"><span class="grow"><b>${c.name}</b><span class="sub">${c.locksmith_name ?? 'Egen låssmed, får beställningar per mejl'}</span></span>${IC.chev}</button>`)}</div>`, { title: 'Kunder' });
}
async function newCustomerView() {
  const o = await api('GET', '/api/owner/overview');
  show(h`<h1>Ny kund</h1>
    <label class="f">Namn<input id="nm" maxlength="80"></label>
    <label class="f">Typ<select id="ty"><option value="brf">Bostadsrättsförening</option><option value="foretag">Företag</option><option value="annat">Annan verksamhet</option></select></label>
    <label class="f">Adress<input id="ad" maxlength="120"></label>
    <label class="f">Låssmed<select id="ls">${o.locksmiths.map((l: any) => h`<option value="${l.id}">${l.name}</option>`)}<option value="">Ingen ansluten, mejla kundens egen låssmed</option></select></label>
    <label class="f" id="oef" hidden>Kundens egen låssmed, e-post<input id="oe" type="email"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="s">Skapa kund</button>`, { back: '/', nav: false, title: 'Ny kund' }, {
    s: guard(async () => {
      const r = await api('POST', '/api/owner/customers', { name: val('#nm'), type: val('#ty'), address: val('#ad') || undefined, locksmith_id: val('#ls') || null, own_locksmith_email: val('#oe') || undefined });
      go('/kund/' + r.id);
    }),
  });
  const sync = () => { ($('#oef') as HTMLElement).hidden = val('#ls') !== ''; };
  $('#ls').addEventListener('change', sync); sync();
}
async function ownerCustomerView(cid: string) {
  const o = await api('GET', '/api/owner/overview');
  const c = o.customers.find((x: any) => x.id === cid);
  if (!c) return go('/');
  show(h`<h1>${c.name}</h1>
    <p class="hint one">${c.locksmith_name ?? 'Egen låssmed: ' + (c.own_locksmith_email ?? '')}</p>
    <button class="big" type="button" data-go="/schema/${cid}">${IC.list}Låsschema<span class="chev">${IC.chev}</span></button>
    <h2>Bjud in ${c.type === 'brf' ? 'styrelsen' : 'administratören'}</h2>
    <label class="f">Namn<input id="an" maxlength="80" autocomplete="off"></label>
    <label class="f">E-post<input id="ae" type="email" autocomplete="off"></label>
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary" type="button" data-a="admin">Skicka inbjudan</button>`, { back: '/', nav: false, title: c.name }, {
    admin: guard(async () => { await api('POST', `/api/owner/customers/${cid}/admins`, { name: val('#an'), email: val('#ae') }); toast('Inbjudan skickad'); ownerCustomerView(cid); }),
  });
}
async function ownerLocksmithsView() {
  const o = await api('GET', '/api/owner/overview');
  show(h`<h1>Låssmeder</h1><div class="list">${o.locksmiths.map((l: any) => h`<div class="item"><span class="grow"><b>${l.name}</b><span class="sub one">${l.email}</span></span><button class="btn link" type="button" data-a="user" data-id="${l.id}">Nytt konto</button></div>`)}</div>
    <details class="more"><summary>Lägg till låssmed</summary>
    <label class="f">Företagsnamn<input id="nm"></label><label class="f">E-post för beställningar<input id="em" type="email"></label>
    <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="add">Lägg till</button></details>`, { title: 'Låssmeder' }, {
    add: guard(async () => { await api('POST', '/api/owner/locksmiths', { name: val('#nm'), email: val('#em') }); ownerLocksmithsView(); }),
    user: el => {
      show(h`<h1>Nytt låssmedskonto</h1><label class="f">Namn<input id="nm"></label><label class="f">E-post<input id="em" type="email"></label>
        <p class="err" id="err" role="alert"></p><button class="btn primary" type="button" data-a="s">Skicka inbjudan</button>`, { back: () => route(), nav: false }, {
        s: guard(async () => { await api('POST', `/api/owner/locksmiths/${el.dataset.id}/users`, { name: val('#nm'), email: val('#em') }); toast('Inbjudan skickad'); go('/lassmeder'); }),
      });
    },
  });
}
async function securityLogView() {
  const l = await api<any[]>('GET', '/api/owner/security-log');
  const EV: Record<string, string> = { login_ok: 'Inloggning', login_failed: 'Misslyckad inloggning', login_locked: 'Inloggning pausad en stund', logout: 'Utloggning', totp_enabled: 'Tvåfaktor påslagen',
    code_sent: 'Kod skickad', role_granted: 'Behörighet given', role_revoked: 'Behörighet borttagen', account_created: 'Konto skapat', export: 'Export', order_approved: 'Godkänd beställning',
    order_denied: 'Nekad beställning', order_ready: 'Klar att hämta', handout: 'Utlämning', id_checked: 'Legitimation kontrollerad', lost_reported: 'Rapporterad borttappad',
    lost_decided: 'Beslut om låsbyte', prices_changed: 'Priser ändrade', schema_changed: 'Låsschema ändrat', customer_created: 'Kund skapad', locksmith_created: 'Låssmed skapad', gallring: 'Gallring av gamla uppgifter', keys_viewed: 'Säkerhetsnycklar visade', keys_saved: 'Säkerhetsnycklar borttagna från servern', demo_switch: 'Demoläge: bytte konto', search: 'Sökning', access_denied: 'Nekad åtkomst', account_disabled: 'Konto avstängt' };
  show(h`<h1>Säkerhetslogg</h1><div class="list">${l.map(x => h`<div class="item"><span class="grow"><b>${EV[x.event] ?? x.event}</b>${x.actor ?? (x.event === 'gallring' ? 'Automatiskt' : 'Okänd')}${x.customer ? ' · ' + x.customer : ''}<br><span class="mut">${new Date(x.at).toLocaleString('sv-SE')}</span></span></div>`)}</div>`,
    { back: '/mer', nav: false, title: 'Säkerhetslogg' });
}

async function keysToSaveView() {
  const r = await api<{ text: string | null }>('GET', '/api/owner/keys-to-save');
  if (!r.text) return show(h`<h1>Säkerhetsnycklar</h1><p>Nycklarna är sparade och borttagna från servern.</p>`, { back: '/mer', nav: false, title: 'Säkerhetsnycklar' });
  show(h`<h1>Spara de här nycklarna</h1>
    <p>Spara dem i din lösenordshanterare. Inte i mejl eller chatt. Utan dem går backuperna inte att använda.</p>
    <pre class="secret">${r.text}</pre>
    <div class="stack"><button class="btn" type="button" data-a="copy">Kopiera</button>
    <button class="btn primary" type="button" data-a="done">Jag har sparat dem</button></div>`, { back: '/mer', nav: false, title: 'Säkerhetsnycklar' }, {
    copy: async () => { await navigator.clipboard.writeText(r.text!); toast('Kopierat'); },
    done: async () => {
      if (!await confirmBox('Har du sparat nycklarna?', ['De tas bort från servern och visas aldrig igen.'], 'Ja, ta bort dem')) return;
      await api('POST', '/api/owner/keys-to-save/done'); toast('Borttagna från servern'); go('/mer');
    },
  });
}

/* =================== Mer =================== */
async function moreView() {
  const opts = viewOptions();
  const demo = mode === 'owner' ? await api('GET', '/api/owner/demo').catch(() => null) : null;
  const roleLabel = (t: any) => t.locksmith_id ? `Låssmed · ${t.ls_name}` : (t.roles ?? []).map((r: any) => `${r.role === 'admin' ? 'Styrelse' : 'Boende'} · ${r.customer}`).join(', ');
  const items: [string, string][] = [];
  if (mode === 'admin' && mem!.own_locksmith) items.push([`/schema/${mem!.customer_id}`, 'Låsschema']);
  if (mode === 'admin') items.push(['/pris', `Pris till ${T().users.toLowerCase()}`], ['/boende', T().users], ['/kvittenser', 'Kvittenser'], ['__export', 'Exportera registret']);
  if (mode === 'ls') items.push(['/priser', 'Era priser']);
  if (mode === 'owner') items.push(['/spara-nycklar', 'Säkerhetsnycklar att spara'], ['/logg', 'Säkerhetslogg']);
  show(h`<h1>Mer</h1><div class="list">${items.map(([p, t]) => p === '__export' ? h`<button class="item" type="button" data-a="exp"><span class="grow"><b>${t}</b></span>${IC.chev}</button>`
      : h`<button class="item" type="button" data-go="${p}"><span class="grow"><b>${t}</b></span>${IC.chev}</button>`)}</div>
    ${opts.length > 1 ? h`<h2>Visa som</h2><div class="stack">${opts.map(o => h`<button class="choice" type="button" data-a="view" data-v="${o.id}" aria-pressed="${(mem ? mode + ':' + mem.customer_id : mode) === o.id}"><span class="radio"></span>${o.label}</button>`)}</div>` : ''}
    ${demo?.enabled && demo.targets.length ? h`<h2>Demoläge</h2><p class="hint">Visa appen som någon annan. Bara testkonton, och varje byte loggas.</p>
      <div class="list">${demo.targets.map((t: any) => h`<button class="item" type="button" data-a="demo" data-id="${t.id}"><span class="grow"><b>${t.name}</b><span class="sub">${roleLabel(t)}</span></span>${IC.chev}</button>`)}</div>` : ''}
    <div class="mt"><button class="btn" type="button" data-a="out">Logga ut</button></div>
    <p class="mut mt">Inloggad som ${me!.name}</p>`, { title: 'Mer' }, {
    view: el => { chooseMode(el.dataset.v); go('/'); },
    demo: guard(async () => {}),
    exp: async () => { if (!await confirmBox('Exportera registret?', ['Filen innehåller vem som har vilken nyckel. Spara den säkert.', 'Exporten loggas.'], 'Ja, exportera')) return;
      location.href = `/api/c/${mem!.customer_id}/export.csv`; },
    out: async () => { await api('POST', '/api/logout'); me = null; sessionStorage.clear(); go('/logga-in'); },
  });
  handlers.demo = async el => {
    try { await api('POST', '/api/owner/demo/switch', { user_id: el.dataset.id }); sessionStorage.clear(); history.replaceState(null, '', '#/'); await start(); }
    catch (e: any) { toast(e.message); }
  };
}

/* =================== Vägval =================== */
async function route() {
  navSeq++;
  const p = location.hash.slice(1) || '/';
  const inv = p.match(/^\/inbjudan\/([\w-]+)$/);
  if (inv) return inviteView(inv[1]);
  if (!me) { if (p !== '/logga-in') return go('/logga-in'); return loginView(); }
  if (p === '/logga-in') return go('/');
  if (p === '/mer') return moreView();
  const R: Record<string, Record<string, () => unknown>> = {
    resident: { '/': residentHome, '/bestall': orderView, '/mina': myKeysView, '/tappat': lostView },
    admin: { '/': adminHome, '/nycklar': () => adminKeysView(), '/lamna-ut': handoutView, '/borttappad': adminLostPick, '/pris': priceView, '/boende': residentsView, '/kvittenser': receiptsView },
    ls: { '/': () => lsHome(), '/kunder': lsCustomersView, '/priser': lsPricesView },
    owner: { '/': ownerHome, '/ny-kund': newCustomerView, '/lassmeder': ownerLocksmithsView, '/logg': securityLogView, '/spara-nycklar': keysToSaveView },
  };
  const kund = p.match(/^\/kund\/([0-9a-f-]{36})$/);
  const sch = p.match(/^\/schema\/([0-9a-f-]{36})$/);
  try {
    if (mode === 'owner' && kund) return await ownerCustomerView(kund[1]);
    if (mode === 'ls' && kund) return await lsCustomerView(kund[1]);
    if (sch) return await schemaView(sch[1]);
    const fn = R[mode][p];
    if (!fn) return go('/');
    await fn();
    ($('#main h1') as HTMLElement | null)?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (e) {
    if (e instanceof Stale || (e instanceof ApiError && e.status === 401)) return;
    show(h`<h1>Något gick fel</h1><p>${e instanceof Error ? e.message : ''}</p><div class="mt"><button class="btn primary" type="button" data-a="r">Försök igen</button></div>`, {}, { r: () => route() });
  }
}
async function start() {
  try { me = await api<Me>('GET', '/api/me'); } catch { me = null; }
  if (me) chooseMode();
  if (me && !me.owner && !me.locksmith && !me.memberships.length) {
    show(h`<h1>Inget konto kopplat</h1><p>Kontakta din förening eller låssmed.</p>`, { nav: false }); return;
  }
  if (location.hash.startsWith('#/logga-in') || !location.hash) go('/'); else route();
}
window.addEventListener('hashchange', route);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start();
