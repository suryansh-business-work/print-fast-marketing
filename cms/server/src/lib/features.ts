import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { HttpError } from './http.js';

// ---------------------------------------------------------------------------
// Feature switches (Settings → Advanced). A tree: turning a parent off turns
// off everything under it. Stored as { key: boolean } on the settings
// document; a key that is not stored is on. Mirrored in the admin at
// cms/admin/src/features/registry.ts — keep the two lists in step.
//
// Changing switches needs the Advanced password (default Admin@12345), which
// unlocks the section for UNLOCK_MINUTES with a signed, short-lived token.
// ---------------------------------------------------------------------------

export interface FeatureDef {
  key: string;
  label: string;
  description?: string;
  children?: FeatureDef[];
}

export const FEATURES: FeatureDef[] = [
  {
    key: 'blog',
    label: 'Blog',
    description: 'Everything about blog posts.',
    children: [
      { key: 'blog.posts', label: 'Posts', children: [
        { key: 'blog.posts.create', label: 'Create new posts' },
        { key: 'blog.posts.delete', label: 'Delete posts' },
        { key: 'blog.posts.import', label: 'Import / export posts' },
        { key: 'blog.posts.revisions', label: 'Post revisions & history' },
      ] },
      { key: 'blog.taxonomies', label: 'Categories & tags' },
      { key: 'blog.authors', label: 'Authors' },
      { key: 'blog.ai', label: 'Write with AI (OpenAI)' },
    ],
  },
  {
    key: 'pages',
    label: 'Pages',
    description: 'Website pages built or edited in the CMS.',
    children: [
      { key: 'pages.create', label: 'Create new pages' },
      { key: 'pages.delete', label: 'Delete pages' },
      { key: 'pages.builtIn', label: 'Edit built-in website pages (import)' },
      { key: 'pages.legacyEditor', label: 'Legacy editor (section forms)' },
      { key: 'pages.liveEditor', label: 'Live editor (visual, GrapesJS)' },
      { key: 'pages.revisions', label: 'Page revisions & history' },
      { key: 'pages.importExport', label: 'Import / export pages as JSON' },
      { key: 'pages.ai', label: 'Edit pages with AI (OpenAI)' },
    ],
  },
  { key: 'navigation', label: 'Navigation menus', description: 'Header and footer menus of the websites.' },
  { key: 'forms', label: 'Form submissions' },
  { key: 'media', label: 'Media library' },
  {
    key: 'seo',
    label: 'SEO & GEO',
    children: [
      { key: 'seo.overrides', label: 'SEO of any page address' },
      { key: 'seo.robots', label: 'robots.txt editor' },
      { key: 'seo.sitemap', label: 'Sitemap settings' },
    ],
  },
  { key: 'tracking', label: 'Tracking & pixels' },
  { key: 'domains', label: 'Domains & DNS', description: 'Domains, A records and DNS checks.' },
  { key: 'redirects', label: 'Redirects' },
  { key: 'openai', label: 'OpenAI', description: 'The OpenAI key and every AI writing button.' },
  { key: 'mcp', label: 'AI connections (MCP)', description: 'Claude, ChatGPT and other apps connected over MCP.' },
  { key: 'server', label: 'Server stats' },
];

const flatten = (defs: FeatureDef[], out: string[] = []) => {
  for (const d of defs) {
    out.push(d.key);
    if (d.children) flatten(d.children, out);
  }
  return out;
};
export const FEATURE_KEYS = flatten(FEATURES);

export type FeatureFlags = Record<string, boolean>;

/** Stored switches → the effective state of every key (a parent off turns its children off). */
export function resolveFeatures(stored: unknown): FeatureFlags {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const out: FeatureFlags = {};
  for (const key of FEATURE_KEYS) {
    const parts = key.split('.');
    let on = true;
    for (let i = 1; i <= parts.length && on; i++) {
      if (raw[parts.slice(0, i).join('.')] === false) on = false;
    }
    out[key] = on;
  }
  return out;
}

/** Only known keys, as booleans. */
export const cleanFeatureInput = (input: unknown): FeatureFlags => {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return Object.fromEntries(FEATURE_KEYS.filter((k) => typeof raw[k] === 'boolean').map((k) => [k, raw[k] as boolean]));
};

// --- current state, cached in memory and refreshed on save -------------------------
let current: FeatureFlags = resolveFeatures({});
export const featuresNow = () => current;
export const featureOn = (key: string) => current[key] !== false;
export const setFeaturesCache = (stored: unknown) => {
  current = resolveFeatures(stored);
};

/** API guard: 403 when the feature (or a parent) is switched off in Settings → Advanced. */
export const requireFeature =
  (...keys: string[]) =>
  (_req: Request, _res: Response, next: NextFunction) => {
    const off = keys.find((k) => !featureOn(k));
    if (off) return next(new HttpError(403, `This feature is switched off in Settings → Advanced (${off}).`, { feature: off }));
    next();
  };

// --- Advanced password and unlock token --------------------------------------------
export const DEFAULT_ADVANCED_PASSWORD = 'Admin@12345';
export const UNLOCK_MINUTES = 30;
export const ADVANCED_HEADER = 'x-pf-advanced';

export const hashAdvancedPassword = (pw: string) => bcrypt.hash(pw, 12);

export async function checkAdvancedPassword(pw: string, hash: string | null | undefined) {
  if (!hash) return pw === DEFAULT_ADVANCED_PASSWORD;
  return bcrypt.compare(pw, hash);
}

const sign = (payload: string) => crypto.createHmac('sha256', `${config.jwtSecret}:pf-advanced`).update(payload).digest('base64url');

/** A token bound to the admin, valid for UNLOCK_MINUTES. */
export function issueUnlockToken(userId: string) {
  const exp = Date.now() + UNLOCK_MINUTES * 60_000;
  const payload = `${userId}.${exp}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(exp).toISOString() };
}

export function verifyUnlockToken(token: string | undefined, userId: string) {
  if (!token) return false;
  const [uid, exp, sig] = token.split('.');
  if (!uid || !exp || !sig || uid !== userId || Number(exp) < Date.now()) return false;
  const expected = sign(`${uid}.${exp}`);
  return expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

/** Guard for changing advanced settings: needs a valid unlock token in X-PF-Advanced. */
export const requireUnlocked = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.admin || !verifyUnlockToken(req.get(ADVANCED_HEADER), String(req.admin._id))) {
    return next(new HttpError(423, 'Advanced settings are locked. Enter the advanced password first.'));
  }
  next();
};
