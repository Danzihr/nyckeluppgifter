// Driftfunktioner: hälsokontroll och säkerhetsnycklarna som ägaren ska spara.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { seed, call, login, app, type Who } from './helpers.js';
import { closeDb } from '../src/db.js';

let S: Awaited<ReturnType<typeof seed>>;
const file = path.join(mkdtempSync(path.join(tmpdir(), 'nu-')), 'spara.txt');
beforeAll(async () => { process.env.KEYS_TO_SAVE_FILE = file; S = await seed(); for (const w of [S.u.owner, S.u.aA, S.u.ls1, S.u.r1]) await login(w); });
afterAll(async () => { await app.close(); await closeDb(); });

describe('Drift', () => {
  it('hälsokontrollen svarar utan inloggning och utan uppgifter', async () => {
    const r = await call('GET', '/api/health');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true });
  });
  it('bara ägaren ser säkerhetsnycklarna, och de raderas när ägaren har sparat dem', async () => {
    writeFileSync(file, 'Backupnyckel: TEST\n');
    for (const w of [S.u.aA, S.u.ls1, S.u.r1] as Who[]) {
      expect((await call('GET', '/api/owner/keys-to-save', w)).status).toBe(403);
      expect((await call('POST', '/api/owner/keys-to-save/done', w)).status).toBe(403);
    }
    expect((await call('GET', '/api/owner/keys-to-save')).status).toBe(401);
    expect(existsSync(file)).toBe(true);
    expect((await call('GET', '/api/owner/keys-to-save', S.u.owner)).json.text).toContain('Backupnyckel');
    expect((await call('POST', '/api/owner/keys-to-save/done', S.u.owner)).status).toBe(200);
    expect(existsSync(file)).toBe(false);
    expect((await call('GET', '/api/owner/keys-to-save', S.u.owner)).json.text).toBeNull();
  });
});
