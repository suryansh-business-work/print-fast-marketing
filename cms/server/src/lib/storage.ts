import fs from 'node:fs';
import path from 'node:path';
import * as yup from 'yup';
import { getSettingsDoc } from '../models/Setting.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { HttpError } from './http.js';
import { featureOn } from './features.js';

// Where uploaded media is kept: this server (VPS, the uploads volume) or ImageKit (CDN).
// Settings → Media storage. The ImageKit private key is stored AES-256-GCM encrypted and never returned.

export type StorageProvider = 'vps' | 'imagekit';

export interface StorageSettings {
  /** Where uploads from the admin go. */
  provider: StorageProvider;
  /** Where uploads from AI apps (MCP) go. 'same' = follow `provider`. */
  mcpProvider: 'same' | StorageProvider;
  imagekit: {
    privateKeyEnc: string;
    /** Public URL endpoint, e.g. https://ik.imagekit.io/yourid (shown for reference; the API returns full URLs). */
    urlEndpoint: string;
    /** Folder inside ImageKit, e.g. /printfast */
    folder: string;
    /** Delete the file at ImageKit when it is deleted in the media library. */
    deleteRemote: boolean;
  };
}

const DEFAULTS: StorageSettings = {
  provider: 'vps',
  mcpProvider: 'same',
  imagekit: { privateKeyEnc: '', urlEndpoint: '', folder: '/printfast', deleteRemote: true },
};

export const storageSchema = yup.object({
  provider: yup.string().oneOf(['vps', 'imagekit']).default('vps'),
  mcpProvider: yup.string().oneOf(['same', 'vps', 'imagekit']).default('same'),
  imagekit: yup
    .object({
      /** Only sent when the key changes; empty keeps the saved one. */
      privateKey: yup.string().trim().max(200).default(''),
      urlEndpoint: yup
        .string()
        .trim()
        .max(200)
        .default('')
        .test('url', 'Use a link like https://ik.imagekit.io/your_id', (v) => !v || /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(v)),
      folder: yup
        .string()
        .trim()
        .max(120)
        .default('/printfast')
        .test('folder', 'Use letters, numbers, dashes and slashes, like /printfast', (v) => !v || /^\/?[\w-]+(\/[\w-]+)*\/?$/.test(v)),
      deleteRemote: yup.boolean().default(true),
    })
    .default({}),
});

export async function loadStorage(): Promise<StorageSettings> {
  const doc = await getSettingsDoc();
  const raw = (doc as unknown as { storage?: Partial<StorageSettings> | null }).storage ?? {};
  return {
    provider: raw.provider === 'imagekit' ? 'imagekit' : 'vps',
    mcpProvider: raw.mcpProvider === 'vps' || raw.mcpProvider === 'imagekit' ? raw.mcpProvider : 'same',
    imagekit: { ...DEFAULTS.imagekit, ...(raw.imagekit ?? {}) },
  };
}

export async function saveStorage(input: yup.InferType<typeof storageSchema>): Promise<StorageSettings> {
  const doc = await getSettingsDoc();
  const cur = await loadStorage();
  const next: StorageSettings = {
    provider: input.provider as StorageProvider,
    mcpProvider: input.mcpProvider as StorageSettings['mcpProvider'],
    imagekit: {
      privateKeyEnc: input.imagekit.privateKey ? encryptSecret(input.imagekit.privateKey) : cur.imagekit.privateKeyEnc,
      urlEndpoint: input.imagekit.urlEndpoint.replace(/\/+$/, ''),
      folder: normFolder(input.imagekit.folder),
      deleteRemote: input.imagekit.deleteRemote,
    },
  };
  if ((next.provider === 'imagekit' || next.mcpProvider === 'imagekit') && !next.imagekit.privateKeyEnc) {
    throw new HttpError(400, 'Add your ImageKit private key first', { 'imagekit.privateKey': 'Add your ImageKit private key' });
  }
  (doc as unknown as { storage: StorageSettings }).storage = next;
  doc.markModified('storage');
  await doc.save();
  return next;
}

/** What the admin sees: everything but the key. */
export const publicStorage = (s: StorageSettings) => ({
  provider: s.provider,
  mcpProvider: s.mcpProvider,
  imagekit: { hasKey: !!s.imagekit.privateKeyEnc, urlEndpoint: s.imagekit.urlEndpoint, folder: s.imagekit.folder, deleteRemote: s.imagekit.deleteRemote },
});

const normFolder = (f: string) => '/' + f.replace(/^\/+|\/+$/g, '');

/** The provider for an upload: an explicit ?storage= wins, then MCP's own default, then the site default. */
export async function pickProvider(explicit: unknown, via: string | undefined): Promise<StorageProvider> {
  // Switched off in Settings → Advanced: everything goes to this server.
  if (!featureOn('media.storage') || !featureOn('media.storage.imagekit')) return 'vps';
  const s = await loadStorage();
  const mcpOwn = via === 'mcp' && featureOn('media.storage.mcp') && s.mcpProvider !== 'same' ? s.mcpProvider : null;
  const want: StorageProvider = explicit === 'vps' || explicit === 'imagekit' ? explicit : (mcpOwn ?? s.provider);
  if (want === 'imagekit' && !s.imagekit.privateKeyEnc) {
    throw new HttpError(400, 'ImageKit is not connected. Add the private key in Settings → Media storage, or upload to the server instead.');
  }
  return want;
}

// --- ImageKit REST (fixed hosts, so a stored value can never point the CMS at an internal address) -------
const UPLOAD_URL = 'https://upload.imagekit.io/api/v1/files/upload';
const API_URL = 'https://api.imagekit.io/v1';

const authHeader = (privateKey: string) => 'Basic ' + Buffer.from(`${privateKey}:`).toString('base64');

async function ikJson(res: Response) {
  const text = await res.text();
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return { message: text.slice(0, 200) };
  }
}

const ikError = (status: number, body: Record<string, unknown>) =>
  new HttpError(
    status === 401 || status === 403 ? 400 : 502,
    status === 401 || status === 403
      ? 'ImageKit did not accept this private key'
      : `ImageKit error (${status}): ${String(body.message ?? 'request failed').slice(0, 160)}`,
  );

export interface RemoteFile {
  fileId: string;
  url: string;
}

/** Upload a local file to ImageKit under the configured folder. The filename is kept, so the URL is stable. */
export async function imagekitUpload(localPath: string, fileName: string, mime: string): Promise<RemoteFile> {
  const s = await loadStorage();
  const key = decryptSecret(s.imagekit.privateKeyEnc);
  if (!key) throw new HttpError(400, 'ImageKit is not connected');
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(localPath) as BlobPart], { type: mime }), path.basename(fileName));
  form.append('fileName', path.basename(fileName));
  form.append('folder', s.imagekit.folder);
  form.append('useUniqueFileName', 'false');
  const res = await fetch(UPLOAD_URL, { method: 'POST', headers: { authorization: authHeader(key) }, body: form, signal: AbortSignal.timeout(120_000) });
  const body = await ikJson(res);
  if (!res.ok) throw ikError(res.status, body);
  if (typeof body.fileId !== 'string' || typeof body.url !== 'string') throw new HttpError(502, 'ImageKit sent an unexpected answer');
  return { fileId: body.fileId, url: body.url };
}

export async function imagekitDelete(fileId: string): Promise<void> {
  const s = await loadStorage();
  const key = decryptSecret(s.imagekit.privateKeyEnc);
  if (!key || !s.imagekit.deleteRemote) return;
  const res = await fetch(`${API_URL}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE', headers: { authorization: authHeader(key) }, signal: AbortSignal.timeout(30_000) });
  // 404: it is already gone. Never block removing the library entry over a remote hiccup.
  if (!res.ok && res.status !== 404) console.warn(`[imagekit] delete ${fileId} failed (${res.status})`);
}

/** Download a file from ImageKit (to copy it). */
export async function imagekitFetch(url: string): Promise<Buffer> {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)imagekit\.io$/i.test(u.hostname)) {
    // A custom CNAME is possible: only allow the endpoint the admin saved.
    const s = await loadStorage();
    const ok = s.imagekit.urlEndpoint && u.origin === new URL(s.imagekit.urlEndpoint).origin;
    if (!ok) throw new HttpError(400, 'That file is not on the saved ImageKit endpoint');
  }
  const res = await fetch(u, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new HttpError(502, `Could not read the file from ImageKit (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Check a private key against the ImageKit account. `key` empty = the saved one. */
export async function imagekitTest(key: string): Promise<{ files: number | null }> {
  const used = key || decryptSecret((await loadStorage()).imagekit.privateKeyEnc);
  if (!used) throw new HttpError(400, 'Enter the ImageKit private key first', { 'imagekit.privateKey': 'Enter the private key' });
  const res = await fetch(`${API_URL}/files?limit=1`, { headers: { authorization: authHeader(used) }, signal: AbortSignal.timeout(20_000) });
  const body = await ikJson(res);
  if (!res.ok) throw ikError(res.status, body);
  return { files: Array.isArray(body) ? (body as unknown[]).length : null };
}
