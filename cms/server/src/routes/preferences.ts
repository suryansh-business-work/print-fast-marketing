import { Router } from 'express';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { clearRendered } from '../lib/pageIndex.js';
import { featureOn, requireFeature } from '../lib/features.js';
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

/** Pages are cached with the menus rewritten, so a change to the blog switch must drop them. */
async function persist(input: Preferences) {
  const wasOn = preferencesNow().blog.enabled;
  const saved = await savePreferences(input);
  if (wasOn !== saved.blog.enabled) clearRendered();
  return saved;
}

preferencesRouter.put('/', ah(async (req, res) => {
  // Blog and RSS options have their own page (PUT /blog); a body without them keeps what is saved.
  const cur = preferencesNow();
  const body = { blog: cur.blog, feed: cur.feed, ...(req.body ?? {}) };
  const input = (await validate(preferencesSchema, body)) as Preferences;
  // Switched off in Settings → Advanced: the time zone stays as saved.
  if (!featureOn('preferences.timezone')) input.locale.timeZone = cur.locale.timeZone;
  // Never let an admin lock themselves out with the IP allow-list.
  const list = buildAllowList(input.security.adminIps);
  if (list && !ipAllowed(req.ip, list) && req.via === 'admin') {
    throw new HttpError(400, `Your current IP (${cleanIp(req.ip)}) is not in the list. Add it first, or you would be locked out.`, {
      'security.adminIps': `Add your own IP (${cleanIp(req.ip)}) to the list`,
    });
  }
  res.json({ preferences: await persist(input), yourIp: cleanIp(req.ip) });
}));

/** Settings → Blog: on/off switch, reading options and RSS feed; the rest of the preferences stay as saved. */
preferencesRouter.get('/blog', requireFeature('blog.settings'), ah(async (_req, res) => {
  const p = await loadPreferences();
  res.json({ blog: p.blog, feed: p.feed });
}));
preferencesRouter.put('/blog', requireFeature('blog.settings'), ah(async (req, res) => {
  const asked = await validate(yup.object({ blog: preferencesSchema.fields.blog, feed: preferencesSchema.fields.feed }), req.body);
  const cur = preferencesNow();
  // Each part is its own switch in Settings → Advanced; a part that is off keeps what is saved.
  const blog = { ...(asked.blog as Preferences['blog']) };
  if (!featureOn('blog.settings.switch')) blog.enabled = cur.blog.enabled;
  if (!featureOn('blog.settings.reading')) Object.assign(blog, { postsPerPage: cur.blog.postsPerPage, relatedPosts: cur.blog.relatedPosts, showReadingTime: cur.blog.showReadingTime });
  const feed = featureOn('blog.settings.rss') ? (asked.feed as Preferences['feed']) : cur.feed;
  const saved = await persist({ ...cur, blog, feed } as Preferences);
  res.json({ blog: saved.blog, feed: saved.feed });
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
