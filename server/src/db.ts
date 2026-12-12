import pg from 'pg';
import { config } from './config.js';

let appPool: pg.Pool | null = null;
let authPool: pg.Pool | null = null;
const pools = () => {
  appPool ??= new pg.Pool({ connectionString: config.appDb(), max: 10 });
  authPool ??= new pg.Pool({ connectionString: config.authDb(), max: 5 });
  return { appPool, authPool };
};

export type Db = pg.PoolClient;

async function tx<T>(pool: pg.Pool, uid: string | null, fn: (c: Db) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('app.uid', $1, true)", [uid ?? '']);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
/** Allt i appen körs som den inloggade användaren. Databasen kontrollerar behörigheten igen (RLS). */
export const asUser = <T>(uid: string, fn: (c: Db) => Promise<T>) => tx(pools().appPool, uid, fn);
/** Bara inloggningen. Den här anslutningen kommer inte åt registret. */
export const asAuth = <T>(fn: (c: Db) => Promise<T>) => tx(pools().authPool, null, fn);
export async function closeDb() { await appPool?.end(); await authPool?.end(); appPool = authPool = null; }
/** Utan inloggad användare. RLS visar då ingenting; används bara för att anropa fasta databasfunktioner som gallringen. */
export const asSystem = <T>(fn: (c: Db) => Promise<T>) => tx(pools().appPool, null, fn);
