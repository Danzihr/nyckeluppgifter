import { createCipheriv, createDecipheriv, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

export function encrypt(plain: string | Buffer): string {
  const key = config.dataKey();
  if (key.length !== 32) throw new Error('DATA_KEY måste vara 32 byte');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(plain), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
export function decrypt(blob: string): Buffer {
  const [v, iv, tag, enc] = blob.split('.');
  if (v !== 'v1') throw new Error('okänt format');
  const d = createDecipheriv('aes-256-gcm', config.dataKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]);
}
export const token = (n = 32) => randomBytes(n).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const sixDigits = () => String(randomBytes(4).readUInt32BE() % 1_000_000).padStart(6, '0');
export function safeEq(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
