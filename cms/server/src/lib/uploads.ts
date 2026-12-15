import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from './http.js';

fs.mkdirSync(config.uploadsDir, { recursive: true });

export const IMAGE_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

/** Identify an image by its magic bytes — the browser-supplied MIME type is not trusted. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a') return 'image/gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 4, 8) === 'ftyp' && /^avi[fs]/.test(buf.toString('ascii', 8, 12))) return 'image/avif';
  return null;
}

export const safeBaseName = (name: string) =>
  path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'image';

export const uniqueFilename = (originalName: string, mime: string) =>
  `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}-${safeBaseName(originalName)}.${IMAGE_EXT[mime] ?? 'bin'}`;

/** Write a verified image buffer into the uploads dir. */
export function storeImage(buf: Buffer, originalName: string) {
  const mime = sniffImage(buf);
  if (!mime) throw new HttpError(415, 'Only JPG, PNG, WebP, GIF or AVIF images are allowed');
  const filename = uniqueFilename(originalName, mime);
  fs.writeFileSync(path.join(config.uploadsDir, filename), buf);
  return { filename, mime, size: buf.length };
}

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

export const zipUpload = multer({
  dest: path.join(os.tmpdir(), 'pf-cms-imports'),
  limits: { fileSize: 500 * 1024 * 1024, files: 1 },
});

export function dirUsage(dir: string): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  const walk = (d: string) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) {
        count++;
        bytes += fs.statSync(p).size;
      }
    }
  };
  try {
    walk(dir);
  } catch {
    /* missing dir = empty */
  }
  return { count, bytes };
}
