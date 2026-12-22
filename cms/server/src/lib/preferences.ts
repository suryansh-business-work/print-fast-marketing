/**
 * Site preferences (Settings → Site preferences). Every option here is wired to
 * behaviour; see where each is read:
 *
 * - locale.*           admin date formatting (GET /preferences/display → cms/admin/src/utils/format.ts)
 * - blog.*, feed.*     the blog, in-process via globalThis.__pfBlogPrefs (cms/blog/src/lib/blog.ts)
 * - blog.enabled        off = /blog answers 404 (blogOffMiddleware, index.ts), the blog's sitemap/llms entries
 *                       are dropped and links to it are removed from the site menus (lib/navigation.ts)
 * - media.*            lib/uploads.ts uploadPolicy (size and kinds of uploads)
 * - maintenance.*      maintenanceMiddleware (index.ts), 503 page for visitors
 * - security.sessionDays     config.sessionDays (lib/session.ts reads it at sign-in)
 * - security.strongPasswords lib/http.ts passwordPolicy (every new password)
 * - security.loginAttempts   routes/auth.ts login rate limit
 * - security.adminIps        adminIpGuard (index.ts) on the admin API
 */
import net from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import { AdminUser } from '../models/AdminUser.js';
import { readSession, SESSION_COOKIE } from './session.js';
import { passwordPolicy } from './http.js';
import { uploadPolicy, type MediaKind } from './uploads.js';
import { escapeHtml } from './text.js';

export const DATE_FORMATS = ['medium', 'short', 'long', 'iso'] as const;
export const MEDIA_KINDS = ['image', 'audio', 'video', 'document'] as const;

const validTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const validLocale = (l: string) => {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([l]).length > 0;
  } catch {
    return false;
  }
};

/** "1.2.3.4", "1.2.3.0/24", "2001:db8::/32". */
export function parseIpRule(rule: string): { ip: string; prefix: number | null; family: 'ipv4' | 'ipv6' } | null {
  const [ip, bits] = rule.trim().split('/');
  const v = net.isIP(ip);
  if (!v) return null;
  const family = v === 4 ? 'ipv4' : 'ipv6';
  if (bits === undefined) return { ip, prefix: null, family };
  const n = Number(bits);
  if (!Number.isInteger(n) || n < 0 || n > (v === 4 ? 32 : 128)) return null;
  return { ip, prefix: n, family };
}

const pathList = (max: number) =>
  yup
    .array(yup.string().trim().required().max(300).matches(/^\/[^\s]*$/, 'Use paths that start with /'))
    .max(max)
    .default([])
    .transform((v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []));

export const preferencesSchema = yup.object({
  locale: yup.object({
    language: yup.string().trim().default('en-US').test('locale', 'Use a language tag like en-US', (v) => !v || validLocale(v)),
    timeZone: yup.string().trim().default('America/New_York').test('tz', 'Pick a valid time zone', (v) => !v || validTimeZone(v)),
    dateFormat: yup.string().oneOf([...DATE_FORMATS]).default('medium'),
  }),
  blog: yup.object({
    /** Off: the blog is not served and its link leaves the website menus. */
    enabled: yup.boolean().default(true),
    postsPerPage: yup.number().typeError('Enter a number').integer().min(3, 'At least 3').max(48, 'At most 48').default(12),
    relatedPosts: yup.number().typeError('Enter a number').integer().min(0).max(3, 'At most 3').default(3),
    showReadingTime: yup.boolean().default(true),
  }),
  feed: yup.object({
    enabled: yup.boolean().default(true),
    items: yup.number().typeError('Enter a number').integer().min(5, 'At least 5').max(100, 'At most 100').default(20),
  }),
  media: yup.object({
    /** 0 = the built-in limits (images 10 MB, audio 100 MB, video 500 MB, PDF 50 MB). */
    maxUploadMb: yup.number().typeError('Enter a number').integer().min(0).max(500, 'At most 500 MB').default(0),
    allowedKinds: yup
      .array(yup.string().oneOf([...MEDIA_KINDS]).required())
      .min(1, 'Allow at least one kind of file')
      .default([...MEDIA_KINDS]),
  }),
  maintenance: yup.object({
    enabled: yup.boolean().default(false),
    title: yup.string().trim().max(120).default('We’ll be right back'),
    message: yup.string().trim().max(1000).default('We’re making some improvements to the site. Please check back shortly.'),
    retryAfterMinutes: yup.number().typeError('Enter a number').integer().min(1).max(1440).default(60),
    allowPaths: pathList(50),
  }),
  security: yup.object({
    sessionDays: yup.number().typeError('Enter a number').integer().min(1, 'At least 1 day').max(90, 'At most 90 days').default(7),
    strongPasswords: yup.boolean().default(false),
    loginAttempts: yup.number().typeError('Enter a number').integer().min(3, 'At least 3').max(100).default(10),
    adminIps: yup
      .array(yup.string().trim().required().test('ip', 'Use an IP like 203.0.113.7 or a range like 203.0.113.0/24', (v) => !!v && !!parseIpRule(v)))
      .max(50)
      .default([])
      .transform((v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [])),
  }),
});
export type Preferences = yup.InferType<typeof preferencesSchema>;

export const PREFERENCE_DEFAULTS: Preferences = preferencesSchema.cast({}) as Preferences;

// ---------------------------------------------------------------------------
// State + wiring
// ---------------------------------------------------------------------------
let current: Preferences = PREFERENCE_DEFAULTS;
let allowList: net.BlockList | null = null;

export const preferencesNow = () => current;

export function castPreferences(stored: unknown): Preferences {
  try {
    return preferencesSchema.cast(stored ?? {}, { stripUnknown: true }) as Preferences;
  } catch {
    return PREFERENCE_DEFAULTS;
  }
}

function wire(p: Preferences) {
  current = p;
  config.sessionDays = p.security.sessionDays;
  passwordPolicy.strong = p.security.strongPasswords;
  uploadPolicy.maxBytes = p.media.maxUploadMb * 1024 * 1024;
  uploadPolicy.kinds = p.media.allowedKinds.length === MEDIA_KINDS.length ? null : (p.media.allowedKinds as MediaKind[]);
  allowList = buildAllowList(p.security.adminIps);
  // The blog runs in this process (cms/blog/src/lib/blog.ts reads it per request).
  (globalThis as Record<string, unknown>).__pfBlogPrefs = () => ({
    enabled: current.blog.enabled,
    postsPerPage: current.blog.postsPerPage,
    relatedPosts: current.blog.relatedPosts,
    showReadingTime: current.blog.showReadingTime,
    rssEnabled: current.feed.enabled,
    rssItems: current.feed.items,
  });
}

export function buildAllowList(rules: string[]) {
  if (!rules.length) return null;
  const list = new net.BlockList();
  for (const r of rules) {
    const p = parseIpRule(r);
    if (!p) continue;
    if (p.prefix === null) list.addAddress(p.ip, p.family);
    else list.addSubnet(p.ip, p.prefix, p.family);
  }
  return list;
}

export async function loadPreferences() {
  const doc = await getSettingsDoc();
  wire(castPreferences(doc.preferences));
  return current;
}

export async function savePreferences(p: Preferences) {
  const doc = await getSettingsDoc();
  doc.set('preferences', p);
  doc.markModified('preferences');
  await doc.save();
  wire(p);
  return current;
}

/** Settings → Blog: false = the blog is switched off. */
export const blogEnabled = () => current.blog.enabled;

export const loginAttemptsLimit = () => current.security.loginAttempts;

/** "::ffff:1.2.3.4" → "1.2.3.4". */
export const cleanIp = (ip: string | undefined) => (ip ?? '').replace(/^::ffff:(?=\d+\.)/, '');

export function ipAllowed(ip: string | undefined, list: net.BlockList | null = allowList) {
  if (!list) return true;
  const clean = cleanIp(ip);
  if (!clean) return false;
  if (clean === '127.0.0.1' || clean === '::1') return true; // loopback: the MCP bridge and health checks
  const v = net.isIP(clean);
  return v ? list.check(clean, v === 4 ? 'ipv4' : 'ipv6') : false;
}

/**
 * Admin API guard: with an allow-list set, signing in and every request made with a
 * browser session must come from a listed address. Public endpoints (forms, the
 * blog API, health) and bearer tokens (AI apps over MCP, API tokens) are not affected.
 */
export function adminIpGuard(req: Request, res: Response, next: NextFunction) {
  if (!allowList) return next();
  const p = req.path;
  if (p === '/health' || p.startsWith('/public') || p.startsWith('/forms') || p === '/preferences/display') return next();
  if (/^Bearer\s/i.test(req.get('authorization') ?? '')) return next();
  if (ipAllowed(req.ip)) return next();
  res.status(403).json({ error: `Admin access is limited to approved IP addresses (yours: ${cleanIp(req.ip) || 'unknown'}). Ask an owner to add it in Settings → Site preferences.` });
}

// ---------------------------------------------------------------------------
// Maintenance mode
// ---------------------------------------------------------------------------
const bypassCache = new Map<string, { at: number; ok: boolean }>();

async function isAdminVisitor(req: Request) {
  const token = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(req.get('cookie') ?? '')?.[1];
  if (!token) return false;
  const hit = bypassCache.get(token);
  if (hit && Date.now() - hit.at < 60_000) return hit.ok;
  const session = readSession(decodeURIComponent(token));
  let ok = false;
  if (session) {
    const user = await AdminUser.findById(session.sub).catch(() => null);
    ok = !!user && user.status === 'active' && user.tokenVersion === session.v;
  }
  if (bypassCache.size > 500) bypassCache.clear();
  bypassCache.set(token, { at: Date.now(), ok });
  return ok;
}

export function maintenancePage(p: Preferences['maintenance'], siteName: string) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(p.title)} · ${escapeHtml(siteName)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px}
main{max-width:560px;text-align:center}h1{font-size:clamp(28px,5vw,40px);line-height:1.15;margin:0 0 12px}p{color:#475569;margin:0;white-space:pre-line}
.badge{display:inline-block;margin-bottom:20px;padding:6px 14px;border-radius:999px;background:#fee2e2;color:#b91c1c;font-weight:600;font-size:13px;letter-spacing:.04em;text-transform:uppercase}</style>
</head><body><main><span class="badge">${escapeHtml(siteName)}</span><h1>${escapeHtml(p.title)}</h1><p>${escapeHtml(p.message)}</p></main></body></html>`;
}

/**
 * 503 for page requests while maintenance mode is on. Signed-in admins see the site;
 * listed paths (prefixes) stay open. Files, the CMS's own shell/fragment requests and
 * POSTs are never blocked. Nginx passes the CMS's 503 through to visitors.
 */
export function maintenanceMiddleware(skip: (req: Request) => boolean, siteName: () => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const m = current.maintenance;
    if (!m.enabled || (req.method !== 'GET' && req.method !== 'HEAD') || skip(req)) return next();
    const last = req.path.split('/').pop() ?? '';
    if (last.includes('.') || req.path.startsWith('/blog/_astro/')) return next();
    const lower = req.path.toLowerCase();
    if (m.allowPaths.some((a) => (a.endsWith('*') ? lower.startsWith(a.slice(0, -1).toLowerCase()) : lower.replace(/\/+$/, '') === a.toLowerCase().replace(/\/+$/, '')))) return next();
    // ?pf-maintenance-preview: show the page a visitor gets, even to a signed-in admin.
    const preview = req.query['pf-maintenance-preview'] !== undefined;
    (preview ? Promise.resolve(false) : isAdminVisitor(req))
      .then((admin) => {
        if (admin) {
          res.set('X-PF-Maintenance', 'bypassed (signed-in admin)');
          return next();
        }
        res.status(503).set({ 'Retry-After': String(m.retryAfterMinutes * 60), 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
        res.type('html').send(maintenancePage(m, siteName()));
      })
      .catch(next);
  };
}

// ---------------------------------------------------------------------------
// Blog switched off (Settings → Blog)
// ---------------------------------------------------------------------------
export function blogOffPage(siteName: string) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Page not found · ${escapeHtml(siteName)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px}
main{max-width:520px;text-align:center}h1{font-size:clamp(28px,5vw,40px);line-height:1.15;margin:0 0 12px}p{color:#475569;margin:0 0 20px}
a{display:inline-block;padding:12px 22px;border-radius:999px;background:#c8161d;color:#fff;font-weight:600;text-decoration:none}</style>
</head><body><main><h1>Page not found</h1><p>The page you are looking for isn’t available.</p><a href="/">Back to the home page</a></main></body></html>`;
}

/**
 * 404 for everything under /blog while the blog is switched off. Signed-in admins get it too:
 * the switch is a real "off", and Settings → Blog is where to turn it back on.
 */
export function blogOffMiddleware(skip: (req: Request) => boolean, siteName: () => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (current.blog.enabled || skip(req)) return next();
    if (req.path !== '/blog' && !req.path.startsWith('/blog/')) return next();
    res.status(404).set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).type('html').send(blogOffPage(siteName()));
  };
}
