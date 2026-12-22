import { Router } from 'express';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { SITES, type SiteKey } from '../lib/pageSchema.js';
import { importLiveMenus, loadNavigation, navigationNow, previewMenus, saveSiteNavigation, siteMenusSchema, type NavMenu } from '../lib/navigation.js';
import { seoStateNow } from '../lib/seo.js';
import { blogEnabled } from '../lib/preferences.js';

/** Header / footer menus. Mounted at /api/cms/navigation behind requireFeature('navigation'). */
export const navigationRouter = Router();
navigationRouter.use(requireAuth, requirePermission('pages', 'settings'));

const siteParam = (v: unknown): SiteKey => {
  const s = String(v ?? '');
  if (!(SITES as readonly string[]).includes(s)) throw new HttpError(400, 'Pick a website (main or shop)');
  return s as SiteKey;
};

/** blogEnabled: false = links to /blog are hidden on the websites (Settings → Blog). */
const status = () => ({ seoEnabled: seoStateNow()?.seo.enabled ?? false, blogEnabled: blogEnabled() });

navigationRouter.get('/', ah(async (_req, res) => {
  res.json({ navigation: await loadNavigation(), ...status() });
}));

navigationRouter.get('/:site', ah(async (req, res) => {
  const site = siteParam(req.params.site);
  await loadNavigation();
  res.json({ site, menus: navigationNow()[site].menus, ...status() });
}));

navigationRouter.put('/:site', ah(async (req, res) => {
  const site = siteParam(req.params.site);
  const { menus } = await validate(siteMenusSchema, req.body);
  const keys = new Set<string>();
  for (const m of menus) {
    if (keys.has(m.key)) throw new HttpError(400, `Two menus share the key "${m.key}"`);
    keys.add(m.key);
  }
  const next = await saveSiteNavigation(site, menus as NavMenu[]);
  res.json({ site, menus: next[site].menus, ...status() });
}));

/** Read the live site's menus (not saved: the admin reviews them, then saves). */
navigationRouter.post('/:site/import', ah(async (req, res) => {
  const site = siteParam(req.params.site);
  try {
    const { menus, found } = await importLiveMenus(site);
    res.json({ site, menus, found });
  } catch (err) {
    throw new HttpError(502, err instanceof Error ? err.message : 'Could not read the live menus');
  }
}));

/** The live home page's <nav> elements rewritten with these menus (unsaved). */
navigationRouter.post('/:site/preview', ah(async (req, res) => {
  const site = siteParam(req.params.site);
  const { menus } = await validate(yup.object({ menus: siteMenusSchema.fields.menus }), req.body);
  res.json({ site, previews: await previewMenus(site, menus as NavMenu[]) });
}));
