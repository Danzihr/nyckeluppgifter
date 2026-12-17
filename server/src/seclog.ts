import type { Db } from './db.js';
// Säkerhetsloggen. Skriv aldrig namn på nycklar med kod, legitimationsuppgifter eller id-nummer här.
export type Ev =
  | 'login_ok' | 'login_failed' | 'login_locked' | 'logout' | 'totp_enabled' | 'code_sent'
  | 'role_granted' | 'role_revoked' | 'account_created' | 'account_disabled'
  | 'export' | 'search' | 'order_approved' | 'order_denied' | 'order_ready'
  | 'handout' | 'id_checked' | 'lost_reported' | 'lost_decided' | 'prices_changed'
  | 'schema_changed' | 'customer_created' | 'locksmith_created' | 'access_denied' | 'gallring' | 'keys_viewed' | 'keys_saved' | 'demo_switch';
export async function seclog(c: Db, actor: string | null, event: Ev, opts: { customer?: string | null; target?: string; detail?: object } = {}) {
  await c.query('insert into security_log (actor_user_id, event, customer_id, target, detail) values ($1,$2,$3,$4,$5)',
    [actor, event, opts.customer ?? null, opts.target ?? null, opts.detail ? JSON.stringify(opts.detail) : null]);
}
