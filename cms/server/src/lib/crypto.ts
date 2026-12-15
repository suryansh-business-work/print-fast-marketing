import crypto from 'node:crypto';
import { config } from '../config.js';

const key = crypto.createHash('sha256').update(`${config.jwtSecret}:pf-cms-secrets`).digest();

/** AES-256-GCM, output `iv.tag.ciphertext` (base64url). */
export function encryptSecret(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

export function decryptSecret(blob: string): string {
  if (!blob) return '';
  try {
    const [iv, tag, enc] = blob.split('.').map((p) => Buffer.from(p, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    // Secret rotated or value corrupted: behave as "no password saved".
    return '';
  }
}

export const randomToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
