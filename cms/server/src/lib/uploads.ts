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
  checkUploadPolicy('image', buf.length);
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

// ---------------------------------------------------------------------------
// Media library: images, audio, video and PDF, each identified by magic bytes.
// ---------------------------------------------------------------------------
export type MediaKind = 'image' | 'audio' | 'video' | 'document';

/** Settings → Site preferences → Media (lib/preferences.ts sets it). 0 / null = built-in limits. */
export const uploadPolicy: { maxBytes: number; kinds: MediaKind[] | null } = { maxBytes: 0, kinds: null };

function checkUploadPolicy(kind: MediaKind, size: number) {
  if (uploadPolicy.kinds && !uploadPolicy.kinds.includes(kind)) {
    throw new HttpError(415, `Uploading ${kind} files is switched off in Settings → Site preferences`);
  }
  if (uploadPolicy.maxBytes && size > uploadPolicy.maxBytes) {
    throw new HttpError(413, `Files can be up to ${Math.round(uploadPolicy.maxBytes / 1048576)} MB (Settings → Site preferences)`);
  }
}

export const MEDIA_TYPES: Record<string, { ext: string; kind: MediaKind; maxBytes: number }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/png': { ext: 'png', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/webp': { ext: 'webp', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/gif': { ext: 'gif', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/avif': { ext: 'avif', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'audio/mpeg': { ext: 'mp3', kind: 'audio', maxBytes: 100 * 1024 * 1024 },
  'audio/wav': { ext: 'wav', kind: 'audio', maxBytes: 100 * 1024 * 1024 },
  'audio/ogg': { ext: 'ogg', kind: 'audio', maxBytes: 100 * 1024 * 1024 },
  'audio/flac': { ext: 'flac', kind: 'audio', maxBytes: 100 * 1024 * 1024 },
  'audio/mp4': { ext: 'm4a', kind: 'audio', maxBytes: 100 * 1024 * 1024 },
  'video/mp4': { ext: 'mp4', kind: 'video', maxBytes: 500 * 1024 * 1024 },
  'video/webm': { ext: 'webm', kind: 'video', maxBytes: 500 * 1024 * 1024 },
  'video/quicktime': { ext: 'mov', kind: 'video', maxBytes: 500 * 1024 * 1024 },
  'application/pdf': { ext: 'pdf', kind: 'document', maxBytes: 50 * 1024 * 1024 },
};

export const kindOfMime = (mime: string): MediaKind => MEDIA_TYPES[mime]?.kind ?? (mime.startsWith('image/') ? 'image' : 'document');

/** Identify an uploaded file from its first bytes; the browser's claim is ignored. */
export function sniffMedia(buf: Buffer): string | null {
  const image = sniffImage(buf);
  if (image) return image;
  if (buf.length < 12) return null;
  const a = (from: number, to: number) => buf.toString('ascii', from, to);
  if (a(0, 4) === '%PDF') return 'application/pdf';
  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WAVE') return 'audio/wav';
  if (a(0, 4) === 'OggS') return 'audio/ogg';
  if (a(0, 4) === 'fLaC') return 'audio/flac';
  if (a(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0)) return 'audio/mpeg';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  if (a(4, 8) === 'ftyp') {
    const brand = a(8, 12);
    if (/^M4[AB] /.test(brand)) return 'audio/mp4';
    if (brand === 'qt  ') return 'video/quicktime';
    if (/^(isom|iso[2-9]|mp4[12]|avc1|dash|MSNV|M4V |mmp4|f4v )/.test(brand)) return 'video/mp4';
  }
  return null;
}

export const mediaFilename = (originalName: string, mime: string) =>
  `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}-${safeBaseName(originalName)}.${MEDIA_TYPES[mime]?.ext ?? 'bin'}`;

/**
 * Move a verified upload (multer temp file) into the uploads dir.
 * imageOnly: for image fields (cover images, the rich editor) that cannot show anything else.
 */
export function storeUpload(tempPath: string, originalName: string, opts: { imageOnly?: boolean } = {}) {
  try {
    const fd = fs.openSync(tempPath, 'r');
    const head = Buffer.alloc(64);
    fs.readSync(fd, head, 0, 64, 0);
    fs.closeSync(fd);
    const size = fs.statSync(tempPath).size;
    const mime = sniffMedia(head);
    const type = mime ? MEDIA_TYPES[mime] : undefined;
    if (!mime || !type || (opts.imageOnly && type.kind !== 'image')) {
      throw new HttpError(
        415,
        opts.imageOnly
          ? 'Only JPG, PNG, WebP, GIF or AVIF images are allowed'
          : 'Use an image (JPG, PNG, WebP, GIF, AVIF), audio (MP3, WAV, OGG, FLAC, M4A), video (MP4, WebM, MOV) or PDF',
      );
    }
    checkUploadPolicy(type.kind, size);
    if (size > type.maxBytes) {
      throw new HttpError(413, `${type.kind[0].toUpperCase()}${type.kind.slice(1)} files can be up to ${Math.round(type.maxBytes / 1048576)} MB`);
    }
    const filename = mediaFilename(originalName, mime);
    // copy + unlink: the temp dir and the uploads volume may be different filesystems.
    fs.copyFileSync(tempPath, path.join(config.uploadsDir, filename));
    return { filename, mime, size, kind: type.kind };
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
}

export const mediaUpload = multer({
  dest: path.join(os.tmpdir(), 'pf-cms-uploads'),
  limits: { fileSize: 500 * 1024 * 1024, files: 20 },
});

export async function diskStats(p: string) {
  try {
    const s = await fs.promises.statfs(p);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { path: p, total, free, used: total - free };
  } catch {
    return { path: p, total: 0, free: 0, used: 0 };
  }
}
