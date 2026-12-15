import { Router } from 'express';
import * as yup from 'yup';
import { ah, escapeRegex, HttpError, str, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { SeoOverride, serializeOverride } from '../models/SeoOverride.js';
import { normalizePath, seoFieldShape } from '../lib/seoSchema.js';
import { invalidateSeo } from '../lib/seo.js';
import { fetchOriginal, parseHtml } from '../lib/siteShell.js';
import { SITES, type SiteKey } from '../lib/pageSchema.js';

/** SEO for any URL that isn't edited as a CMS page or post (built-in pages, blog listings). */
export const seoRouter = Router();
seoRouter.use(requireAuth, requirePermission('pages', 'settings'));

const overrideSchema = yup.object({
  site: yup.string().oneOf([...SITES], 'Pick a website').default('main'),
  path: yup
    .string()
    .trim()
    .required('Enter the page address, like /about-us/')
    .max(300)
    .test('path', 'Use a path on the site, like /about-us/', (v) => !!v && /^\/?[\w\-./~%]*$/.test(v) && !v.includes('//') && !/^https?:/i.test(v))
    .transform((v: string) => normalizePath(v)),
  ...seoFieldShape,
});

seoRouter.get('/overrides', ah(async (req, res) => {
  const filter: Record<string, unknown> = {};
  const site = str(req.query.site);
  if ((SITES as readonly string[]).includes(site)) filter.site = site;
  const search = str(req.query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ path: rx }, { seoTitle: rx }];
  }
  const rows = await SeoOverride.find(filter).sort({ site: 1, path: 1 }).limit(500);
  res.json({ items: rows.map(serializeOverride) });
}));

seoRouter.get('/inspect', ah(async (req, res) => {
  const site = (str(req.query.site) || 'main') as SiteKey;
  if (!(SITES as readonly string[]).includes(site)) throw new HttpError(400, 'Pick a website');
  const path = normalizePath(str(req.query.path));
  const override = await SeoOverride.findOne({ site, path });
  // The page as built into the site (the shell request skips CMS changes).
  const html = await fetchOriginal(site, path, true);
  let live = null;
  if (html) {
    const head = parseHtml(html).querySelector('head');
    const meta = (sel: string) => head?.querySelector(sel)?.getAttribute('content') ?? '';
    live = {
      title: head?.querySelector('title')?.text.trim() ?? '',
      description: meta('meta[name="description"]'),
      keywords: meta('meta[name="keywords"]'),
      canonical: head?.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
      ogImage: meta('meta[property="og:image"]'),
      robots: meta('meta[name="robots"]'),
    };
  }
  res.json({ site, path, live, override: override ? serializeOverride(override) : null });
}));

seoRouter.post('/overrides', ah(async (req, res) => {
  const input = await validate(overrideSchema, req.body);
  if (await SeoOverride.exists({ site: input.site, path: input.path })) {
    throw new HttpError(409, 'This address already has SEO settings', { path: 'Already set — edit the existing one' });
  }
  const row = await SeoOverride.create({ ...input, updatedBy: req.admin!._id });
  await invalidateSeo();
  res.status(201).json({ item: serializeOverride(row) });
}));

seoRouter.put('/overrides/:id', ah(async (req, res) => {
  const row = await SeoOverride.findById(String(req.params.id)).catch(() => null);
  if (!row) throw new HttpError(404, 'Not found');
  const input = await validate(overrideSchema, req.body);
  const clash = await SeoOverride.findOne({ site: input.site, path: input.path, _id: { $ne: row._id } });
  if (clash) throw new HttpError(409, 'This address already has SEO settings', { path: 'Already set for another entry' });
  row.set({ ...input, updatedBy: req.admin!._id });
  await row.save();
  await invalidateSeo();
  res.json({ item: serializeOverride(row) });
}));

seoRouter.delete('/overrides/:id', ah(async (req, res) => {
  await SeoOverride.deleteOne({ _id: String(req.params.id) }).catch(() => null);
  await invalidateSeo();
  res.json({ ok: true });
}));
