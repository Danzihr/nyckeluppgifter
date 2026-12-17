// Läser ett inklistrat låsschema (från Excel, låsprogrammet eller vanlig text) i telefonen.
// Inget skickas någonstans här. Rader som kan innehålla koder (fem siffror i rad eller fler) används aldrig
// och visas inte heller igen, bara radnumret.
//
// Två sätt att skriva:
//  1. Tabell (som ett vanligt låsschema): första raden är dörrarnas märkning, en rad per nyckel och ett X där nyckeln passar.
//        Nyckel  Namn          E1  TV  F1
//        H       Portnyckel    X
//        T       Tvättstuga        X   X
//     En andra rad med "Plats" först ger dörrarnas namn.
//  2. Listor under rubrikerna "Dörrar" och "Nycklar":
//        Dörrar
//        E1; Entré Exempelvägen 4
//        Nycklar
//        H; Portnyckel; E1 TV

export type Door = { designation: string; location: string };
export type Key = { designation: string; name: string; doors: string[] };
export type Parsed = { doors: Door[]; keys: Key[]; skipped: { line: number; why: string }[] };

const DES = /^[A-Za-zÅÄÖåäö0-9-]{1,8}$/;
const MARK = /^(x|●|•|\*|✓|✔|1|ja|j)$/i;
export const looksLikeCode = (s: string) => /[0-9]{5,}/.test(s.replace(/[\s-]/g, ''));
const cells = (line: string) =>
  (line.includes('\t') ? line.split('\t') : line.includes(';') ? line.split(';') : line.trim().split(/\s{2,}/)).map(c => c.trim());
const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);

export function parseSchema(text: string): Parsed {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: Parsed = { doors: [], keys: [], skipped: [] };
  const rows = lines.map((l, i) => ({ n: i + 1, raw: l, c: cells(l) })).filter(r => r.raw.trim());
  if (!rows.length) return out;
  const skip = (n: number, why: string) => out.skipped.push({ line: n, why });

  // Tabell? Första raden har minst två dörrmärkningar och någon rad har ett X.
  const head = rows[0];
  const doorCols = head.c.map((v, i) => (i > 0 && DES.test(v) && !/^(namn|nyckel|märkning)$/i.test(v) ? i : -1)).filter(i => i > 0);
  const hasMarks = rows.slice(1).some(r => r.c.some((v, i) => i > 0 && MARK.test(v)));
  if (doorCols.length >= 2 && hasMarks) {
    if (looksLikeCode(head.raw)) { skip(head.n, 'kan innehålla en kod'); return out; }
    const nameCol = head.c.findIndex((v, i) => i > 0 && !doorCols.includes(i));
    let body = rows.slice(1);
    const locRow = body[0] && /^(plats|placering|dörr|dörrar)?$/i.test(body[0].c[0]) && !body[0].c.some(v => MARK.test(v)) ? body[0] : null;
    if (locRow) body = body.slice(1);
    for (const i of doorCols) {
      const d = head.c[i];
      let loc = locRow?.c[i] ? clean(locRow.c[i], 60) : '';
      if (loc && looksLikeCode(loc)) { skip(locRow!.n, 'kan innehålla en kod'); loc = ''; }
      out.doors.push({ designation: d, location: loc || `Dörr ${d}` });
    }
    for (const r of body) {
      if (looksLikeCode(r.raw)) { skip(r.n, 'kan innehålla en kod'); continue; }
      const d = r.c[0];
      if (!DES.test(d ?? '')) { skip(r.n, 'märkningen saknas eller är längre än 8 tecken'); continue; }
      const name = nameCol > 0 && r.c[nameCol] ? clean(r.c[nameCol], 60) : `Nyckel ${d}`;
      out.keys.push({ designation: d, name, doors: doorCols.filter(i => MARK.test(r.c[i] ?? '')).map(i => head.c[i]) });
    }
    return dedupe(out);
  }

  // Listor.
  let mode: 'doors' | 'keys' | null = null;
  for (const r of rows) {
    const t = r.raw.trim().replace(/:$/, '');
    if (/^(dörrar|cylindrar|dörrar och cylindrar)$/i.test(t)) { mode = 'doors'; continue; }
    if (/^nycklar$/i.test(t)) { mode = 'keys'; continue; }
    if (looksLikeCode(r.raw)) { skip(r.n, 'kan innehålla en kod'); continue; }
    const c = r.c.length >= 2 ? r.c : r.raw.trim().split(/\s+/).length >= 2 ? [r.raw.trim().split(/\s+/)[0], r.raw.trim().split(/\s+/).slice(1).join(' ')] : r.c;
    const m = mode ?? (c.length >= 3 ? 'keys' : 'doors');
    const d = c[0];
    if (!DES.test(d ?? '')) { skip(r.n, 'märkningen saknas eller är längre än 8 tecken'); continue; }
    if (!c[1]) { skip(r.n, m === 'doors' ? 'platsen saknas' : 'namnet saknas'); continue; }
    if (m === 'doors') out.doors.push({ designation: d, location: clean(c[1], 60) });
    else out.keys.push({ designation: d, name: clean(c[1], 60), doors: (c[2] ?? '').split(/[\s,]+/).filter(x => DES.test(x)) });
  }
  return dedupe(out);
}

function dedupe(p: Parsed): Parsed {
  const seen = new Set<string>();
  p.doors = p.doors.filter(d => !seen.has('d' + d.designation.toUpperCase()) && seen.add('d' + d.designation.toUpperCase()));
  p.keys = p.keys.filter(k => !seen.has('k' + k.designation.toUpperCase()) && seen.add('k' + k.designation.toUpperCase()));
  return p;
}
