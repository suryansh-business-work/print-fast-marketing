import { Router } from 'express';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { buildAllowList, cleanIp, ipAllowed, loadPreferences, preferencesNow, preferencesSchema, savePreferences, type Preferences } from '../lib/preferences.js';
import { getSettingsDoc } from '../models/Setting.js';
import { Page } from '../models/Page.js';
import { Post } from '../models/Post.js';
import { Taxonomy } from '../models/Taxonomy.js';
import { Author } from '../models/Author.js';
import { SeoOverride } from '../models/SeoOverride.js';
import { Media, MediaFolder } from '../models/Media.js';

/** Site preferences. Mounted at /api/cms/preferences. */
export const preferencesRouter = Router();

/** Locale / time zone / date format for the admin's date formatting (no secrets; no sign-in needed). */
preferencesRouter.get('/display', (_req, res) => {
  const { language, timeZone, dateFormat } = preferencesNow().locale;
  res.set('Cache-Control', 'no-store').json({ language, timeZone, dateFormat });
});

preferencesRouter.use(requireAuth, requirePermission('settings'));

preferencesRouter.get('/', ah(async (req, res) => {
  res.json({ preferences: await loadPreferences(), yourIp: cleanIp(req.ip) });
}));

preferencesRouter.put('/', ah(async (req, res) => {
  const input = (await validate(preferencesSchema, req.body)) as Preferences;
  // Never let an admin lock themselves out with the IP allow-list.
  const list = buildAllowList(input.security.adminIps);
  if (list && !ipAllowed(req.ip, list) && req.via === 'admin') {
    throw new HttpError(400, `Your current IP (${cleanIp(req.ip)}) is not in the list. Add it first, or you would be locked out.`, {
      'security.adminIps': `Add your own IP (${cleanIp(req.ip)}) to the list`,
    });
  }
  res.json({ preferences: await savePreferences(input), yourIp: cleanIp(req.ip) });
}));

// Secrets and internal fields left out of the export.
const SECRET_KEYS = new Set(['passEnc', 'passwordHash', 'tokenEnc', 'keyEnc', 'apiKeyEnc', 'secretEnc', 'clientSecret']);
function stripSecrets(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripSecrets);
  // Plain objects only: ObjectIds and Dates serialise themselves.
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (SECRET_KEYS.has(k) || /enc$/i.test(k) || /secret|password/i.test(k)) continue;
      out[k] = stripSecrets(val);
    }
    return out;
  }
  return v;
}

/** Danger zone: every page, post, taxonomy, author, SEO override, media record and setting (no secrets) as JSON. */
preferencesRouter.get('/export', ah(async (_req, res) => {
  const [settings, pages, posts, taxonomies, authors, seoOverrides, media, mediaFolders] = await Promise.all([
    getSettingsDoc(),
    Page.find().lean(),
    Post.find().lean(),
    Taxonomy.find().lean(),
    Author.find().lean(),
    SeoOverride.find().lean(),
    Media.find().lean(),
    MediaFolder.find().lean(),
  ]);
  const s = settings.toObject() as Record<string, unknown>;
  delete s.advanced;
  const payload = {
    format: 'printfast-cms-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    counts: { pages: pages.length, posts: posts.length, taxonomies: taxonomies.length, authors: authors.length, seoOverrides: seoOverrides.length, media: media.length },
    settings: stripSecrets(s),
    pages,
    posts,
    taxonomies,
    authors,
    seoOverrides,
    media,
    mediaFolders,
  };
  res.set('Content-Disposition', `attachment; filename="printfast-cms-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.type('application/json').send(JSON.stringify(payload, null, 2));
}));
