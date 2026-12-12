// Engångskoder enligt standarden RFC 6238 (samma som alla appar för engångskoder använder).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf: Buffer) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += A[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += A[(val << (5 - bits)) & 31];
  return out;
}
function unbase32(s: string) {
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) { const i = A.indexOf(ch); if (i < 0) throw new Error('fel'); val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newSecret = () => base32(randomBytes(20));
export function totpAt(secret: string, step: number) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}
/** Godkänner koden för nu, och ett steg före eller efter (klockan i telefonen kan gå lite fel). */
export function checkTotp(code: string, secret: string, now = Date.now()) {
  const step = Math.floor(now / 30000);
  return [-1, 0, 1].some(d => timingSafeEqual(Buffer.from(totpAt(secret, step + d)), Buffer.from(code.padEnd(6).slice(0, 6))));
}
export const totpUri = (email: string, secret: string) =>
  `otpauth://totp/Nyckeluppgifter:${encodeURIComponent(email)}?secret=${secret}&issuer=Nyckeluppgifter&algorithm=SHA1&digits=6&period=30`;
