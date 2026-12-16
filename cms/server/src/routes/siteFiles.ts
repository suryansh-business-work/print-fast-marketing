import { Router } from 'express';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { featureOn, requireFeature } from '../lib/features.js';
import { config } from '../config.js';
import { SITES, type SiteKey } from '../lib/pageSchema.js';
import { seoStateNow } from '../lib/seo.js';
import { buildSitemap, castSiteFiles, generatedRobots, loadSiteFiles, saveSiteFiles, servedRobots, siteFilesSchema, sitemapUrl } from '../lib/siteFiles.js';

/** robots.txt & sitemap settings. Mounted at /api/cms/site-files behind requireFeature('seo'). */
export const siteFilesRouter = Router();
siteFilesRouter.use(requireAuth, requirePermission('settings'));

const siteOf = (v: unknown): SiteKey => {
  const s = String(v ?? 'main');
  if (!(SITES as readonly string[]).includes(s)) throw new HttpError(400, 'Pick a website (main or shop)');
  return s as SiteKey;
};

const urls = (files = castSiteFiles(null)) =>
  Object.fromEntries(
    SITES.map((site) => [
      site,
      {
        robots: `${config.siteOrigins[site]}/robots.txt`,
        sitemap: sitemapUrl(site, files),
        pagesSitemap: `${config.siteOrigins[site]}/pages-sitemap.xml`,
        staticSitemap: `${config.siteOrigins[site]}/sitemap-index.xml`,
        ...(site === 'main' ? { blogSitemap: `${config.siteOrigins.main}/blog/sitemap.xml` } : {}),
      },
    ]),
  );

siteFilesRouter.get('/', ah(async (_req, res) => {
  const files = await loadSiteFiles();
  res.json({ files, urls: urls(files), seoEnabled: seoStateNow()?.seo.enabled ?? false });
}));

siteFilesRouter.put('/', ah(async (req, res) => {
  const input = (await validate(siteFilesSchema, req.body)) as ReturnType<typeof castSiteFiles>;
  const current = await loadSiteFiles();
  // A switched-off part keeps what is stored.
  const next = castSiteFiles({
    robots: featureOn('seo.robots') ? input.robots : current.robots,
    sitemap: featureOn('seo.sitemap') ? input.sitemap : current.sitemap,
  });
  const files = await saveSiteFiles(next);
  res.json({ files, urls: urls(files), seoEnabled: seoStateNow()?.seo.enabled ?? false });
}));

/** The generated robots.txt (SEO settings), for "start from the generated file". */
siteFilesRouter.get('/robots/generated', requireFeature('seo.robots'), ah(async (req, res) => {
  const site = siteOf(req.query.site);
  res.json({ site, text: generatedRobots(site) });
}));

/** What /robots.txt would serve with these (unsaved) settings; null = the static site's own file. */
siteFilesRouter.post('/robots/preview', requireFeature('seo.robots'), ah(async (req, res) => {
  const site = siteOf(req.body?.site);
  const input = await validate(siteFilesSchema, req.body?.files ?? {});
  const served = servedRobots(site, castSiteFiles(input));
  res.json({ site, ...(served ?? { text: null, source: 'static' }) });
}));

/** The sitemap with these (unsaved) settings: { xml, count, kind }. */
siteFilesRouter.post('/sitemap/preview', requireFeature('seo.sitemap'), ah(async (req, res) => {
  const site = siteOf(req.body?.site);
  const input = await validate(yup.object({ files: siteFilesSchema }), { files: req.body?.files ?? {} });
  const cfg = castSiteFiles(input.files).sitemap[site];
  const out = await buildSitemap(site, cfg);
  res.json({ site, url: `${config.siteOrigins[site]}${cfg.path}`, ...out, xml: out.xml.length > 200_000 ? `${out.xml.slice(0, 200_000)}\n<!-- … truncated in the preview … -->` : out.xml });
}));
