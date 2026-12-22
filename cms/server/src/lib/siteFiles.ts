/**
 * robots.txt and sitemap.xml of print-fast.com and shop.print-fast.com
 * (Settings → robots.txt & sitemap).
 *
 * Host Nginx sends every *.xml / *.txt request on these sites to the CMS first
 * and serves the static site's file when the CMS answers 404
 * (scripts/render-nginx.mjs). siteFilesMiddleware answers:
 *   /robots.txt      custom text, or the generated file (lib/seo.ts robotsTxt) plus the CMS sitemap line
 *   <sitemap path>   the CMS sitemap, when switched on for that site
 * and passes everything else on (→ 404 → the static file).
 */
import type { NextFunction, Request, Response } from 'express';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import { Page, pagePath } from '../models/Page.js';
import { Post } from '../models/Post.js';
import { blogEnabled } from './preferences.js';
import { Author } from '../models/Author.js';
import { featureOn } from './features.js';
import { overrideFor, robotsTxt, seoStateNow } from './seo.js';
import { SHELL_HEADER } from './siteShell.js';
import { sitePages } from './sitePages.js';
import { escapeHtml } from './text.js';
import { SITES, type SiteKey } from './pageSchema.js';

export const CHANGEFREQS = ['', 'always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'] as const;

const RESERVED_SITEMAP = /^\/(admin|api|media|blog)(\/|$)/;

const robotsShape = yup.object({
  mode: yup.string().oneOf(['generated', 'custom']).default('generated'),
  custom: yup
    .string()
    .default('')
    .max(50_000, 'Keep robots.txt under 50,000 characters')
    .test('ua', 'A robots.txt needs at least one "User-agent:" line', function (v) {
      return this.parent.mode !== 'custom' || /^\s*user-agent\s*:/im.test(v ?? '');
    }),
});

const sitemapShape = yup.object({
  enabled: yup.boolean().default(false),
  path: yup
    .string()
    .trim()
    .default('/sitemap.xml')
    .transform((v: string) => (v && !v.startsWith('/') ? `/${v}` : v))
    .matches(/^\/[a-z0-9][a-z0-9._/-]*\.xml$/i, 'Use a path ending in .xml, like /sitemap.xml')
    .test('reserved', 'This address is used by the CMS or the blog', (v) => !v || (!RESERVED_SITEMAP.test(v) && v !== '/pages-sitemap.xml')),
  index: yup.boolean().default(false),
  include: yup.object({
    builtIn: yup.boolean().default(true),
    cmsPages: yup.boolean().default(true),
    posts: yup.boolean().default(true),
    taxonomies: yup.boolean().default(true),
    authors: yup.boolean().default(false),
  }),
  exclude: yup
    .array(yup.string().trim().required().max(300).matches(/^\/[^\s]*$/, 'Use paths that start with /, like /thank-you/ or /lp/*'))
    .max(200)
    .default([])
    .transform((v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [])),
  changefreq: yup.string().oneOf([...CHANGEFREQS]).default(''),
  priority: yup
    .number()
    .nullable()
    .default(null)
    .transform((v, orig) => (orig === '' || orig === null || Number.isNaN(v) ? null : v))
    .min(0, 'Between 0.0 and 1.0')
    .max(1, 'Between 0.0 and 1.0'),
});

export const siteFilesSchema = yup.object({
  robots: yup.object({ main: robotsShape, shop: robotsShape }),
  sitemap: yup.object({ main: sitemapShape, shop: sitemapShape }),
});
export type SiteFiles = yup.InferType<typeof siteFilesSchema>;
export type SitemapConfig = yup.InferType<typeof sitemapShape>;

let current: SiteFiles = siteFilesSchema.cast({}) as SiteFiles;

export const siteFilesNow = () => current;

export function castSiteFiles(stored: unknown): SiteFiles {
  try {
    return siteFilesSchema.cast(stored ?? {}, { stripUnknown: true }) as SiteFiles;
  } catch {
    return siteFilesSchema.cast({}) as SiteFiles;
  }
}

export async function loadSiteFiles() {
  current = castSiteFiles((await getSettingsDoc()).siteFiles);
  return current;
}

export async function saveSiteFiles(next: SiteFiles) {
  const doc = await getSettingsDoc();
  doc.set('siteFiles', next);
  doc.markModified('siteFiles');
  await doc.save();
  current = next;
  sitemapCache.clear();
  return current;
}

// ---------------------------------------------------------------------------
// robots.txt
// ---------------------------------------------------------------------------
const seoOn = () => seoStateNow()?.seo.enabled ?? false;

export const sitemapUrl = (site: SiteKey, files: SiteFiles = current) => `${config.siteOrigins[site]}${files.sitemap[site].path}`;

/** The generated file (SEO settings) with the CMS sitemap listed. */
export function generatedRobots(site: SiteKey, files: SiteFiles = current) {
  let text = robotsTxt(site);
  const sm = files.sitemap[site];
  if (sm.enabled && featureOn('seo.sitemap')) {
    const line = `Sitemap: ${sitemapUrl(site, files)}`;
    if (!text.includes(line)) {
      const lines = text.split('\n');
      const last = lines.map((l) => l.startsWith('Sitemap:')).lastIndexOf(true);
      if (last >= 0) lines.splice(last + 1, 0, line);
      else lines.push('', line);
      text = lines.join('\n');
    }
  }
  return text;
}

/** What /robots.txt serves now, or null when the static site's own file is used. */
export function servedRobots(site: SiteKey, files: SiteFiles = current): { text: string; source: 'custom' | 'generated' } | null {
  if (!featureOn('seo.robots')) return seoOn() ? { text: robotsTxt(site), source: 'generated' } : null;
  const r = files.robots[site];
  if (r.mode === 'custom' && r.custom.trim()) return { text: r.custom.replace(/\r\n/g, '\n').trimEnd() + '\n', source: 'custom' };
  return seoOn() ? { text: generatedRobots(site, files), source: 'generated' } : null;
}

// ---------------------------------------------------------------------------
// Sitemap
// ---------------------------------------------------------------------------
const sitemapCache = new Map<string, { at: number; xml: string }>();
const SITEMAP_TTL_MS = 5 * 60_000;

const slugify = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function excluded(path: string, rules: string[]) {
  const p = path.toLowerCase();
  return rules.some((r) => {
    const rule = r.toLowerCase();
    if (rule.endsWith('*')) return p.startsWith(rule.slice(0, -1));
    return p.replace(/\/+$/, '') === rule.replace(/\/+$/, '');
  });
}

/** Child sitemaps of the static site's own sitemap index (read past the CMS). */
async function staticSitemaps(site: SiteKey): Promise<string[]> {
  const origin = config.siteOrigins[site];
  try {
    const res = await fetch(`${origin}/sitemap-index.xml`, {
      headers: { [SHELL_HEADER]: '1', Accept: 'application/xml', 'User-Agent': 'PrintFast-CMS/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const xml = await res.text();
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
      if (locs.length) return locs;
    }
  } catch {
    /* fall back to the configured list */
  }
  return config.siteSitemaps.filter((s) => s.site === site).map((s) => s.url);
}

interface UrlEntry {
  loc: string;
  lastmod?: Date | null;
}

/** Every URL the sitemap lists for a site (flat mode). */
export async function sitemapEntries(site: SiteKey, cfg: SitemapConfig): Promise<UrlEntry[]> {
  const origin = config.siteOrigins[site];
  const byPath = new Map<string, Date | null>();
  const add = (path: string, lastmod: Date | null = null) => {
    if (excluded(path, cfg.exclude)) return;
    if (overrideFor(site, path)?.noindex) return;
    const prev = byPath.get(path);
    if (prev === undefined || (lastmod && (!prev || lastmod > prev))) byPath.set(path, lastmod);
  };

  if (cfg.include.builtIn) {
    const { pages } = await sitePages();
    for (const p of pages.filter((x) => x.site === site)) add(p.path.endsWith('/') ? p.path : `${p.path}/`);
  }
  if (cfg.include.cmsPages) {
    const rows = await Page.find({ site, status: 'published' }).select('slug updatedAt noindex').lean();
    for (const r of rows) {
      const path = pagePath(r.slug ?? '');
      if (r.noindex) byPath.delete(path);
      else add(path, r.updatedAt ? new Date(r.updatedAt) : null);
    }
  }
  if (site === 'main' && blogEnabled() && (cfg.include.posts || cfg.include.taxonomies || cfg.include.authors)) {
    const posts = await Post.find({ status: 'published', publishedAt: { $lte: new Date() }, noindex: { $ne: true } })
      .select('slug updatedAt categories tags authors')
      .lean();
    if (cfg.include.posts) {
      const newest = posts.reduce<Date | null>((m, p) => (p.updatedAt && (!m || new Date(p.updatedAt) > m) ? new Date(p.updatedAt) : m), null);
      add('/blog/', newest);
      for (const p of posts) add(`/blog/${encodeURIComponent(p.slug ?? '')}/`, p.updatedAt ? new Date(p.updatedAt) : null);
    }
    if (cfg.include.taxonomies) {
      const cats = new Set<string>();
      const tags = new Set<string>();
      for (const p of posts) {
        for (const c of (p.categories as string[] | undefined) ?? []) cats.add(slugify(c));
        for (const t of (p.tags as string[] | undefined) ?? []) tags.add(slugify(t));
      }
      for (const c of cats) if (c) add(`/blog/category/${c}/`);
      for (const t of tags) if (t) add(`/blog/tag/${t}/`);
    }
    if (cfg.include.authors) {
      const ids = new Set(posts.flatMap((p) => ((p.authors as unknown[] | undefined) ?? []).map(String)));
      if (ids.size) {
        const authors = await Author.find({ _id: { $in: [...ids] } }).select('slug').lean();
        if (authors.length) add('/blog/authors/');
        for (const a of authors) if (a.slug) add(`/blog/author/${a.slug}/`);
      }
    }
  }
  return [...byPath]
    .sort(([a], [b]) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)))
    .map(([path, lastmod]) => ({ loc: `${origin}${path}`, lastmod }));
}

export async function buildSitemap(site: SiteKey, cfg: SitemapConfig): Promise<{ xml: string; count: number; kind: 'urlset' | 'index' }> {
  const origin = config.siteOrigins[site];
  if (cfg.index) {
    const locs: string[] = [];
    if (cfg.include.builtIn) locs.push(...(await staticSitemaps(site)));
    if (cfg.include.cmsPages) locs.push(`${origin}/pages-sitemap.xml`);
    if (site === 'main' && blogEnabled() && (cfg.include.posts || cfg.include.taxonomies || cfg.include.authors)) locs.push(`${origin}/blog/sitemap.xml`);
    const now = new Date().toISOString();
    const body = [...new Set(locs)].map((l) => `  <sitemap>\n    <loc>${escapeHtml(l)}</loc>\n    <lastmod>${now}</lastmod>\n  </sitemap>`).join('\n');
    return {
      xml: `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`,
      count: locs.length,
      kind: 'index',
    };
  }
  const entries = await sitemapEntries(site, cfg);
  const body = entries
    .map((e) => {
      const isHome = e.loc === `${origin}/`;
      const parts = [`    <loc>${escapeHtml(e.loc)}</loc>`];
      if (e.lastmod) parts.push(`    <lastmod>${e.lastmod.toISOString()}</lastmod>`);
      if (cfg.changefreq) parts.push(`    <changefreq>${cfg.changefreq}</changefreq>`);
      if (cfg.priority != null) parts.push(`    <priority>${(isHome ? 1 : cfg.priority).toFixed(1)}</priority>`);
      return `  <url>\n${parts.join('\n')}\n  </url>`;
    })
    .join('\n');
  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
    count: entries.length,
    kind: 'urlset',
  };
}

async function cachedSitemap(site: SiteKey) {
  const key = `${site}:${JSON.stringify(current.sitemap[site])}`;
  const hit = sitemapCache.get(key);
  if (hit && Date.now() - hit.at < SITEMAP_TTL_MS) return hit.xml;
  const { xml } = await buildSitemap(site, current.sitemap[site]);
  sitemapCache.set(key, { at: Date.now(), xml });
  return xml;
}
export const clearSitemapCache = () => sitemapCache.clear();

// ---------------------------------------------------------------------------
// Serving (index.ts mounts this before the other SEO files)
// ---------------------------------------------------------------------------
export function siteFilesMiddleware(siteOf: (req: Request) => SiteKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.get(SHELL_HEADER)) return next();
    const p = req.path;
    if (!p.endsWith('.txt') && !p.endsWith('.xml')) return next();
    const site = siteOf(req);
    if (p === '/robots.txt') {
      if (!featureOn('seo.robots')) return next();
      const served = servedRobots(site);
      if (!served) return next();
      return void res.set('Cache-Control', 'public, max-age=300').type('text/plain').send(served.text);
    }
    const sm = current.sitemap[site];
    if (sm.enabled && featureOn('seo.sitemap') && p.toLowerCase() === sm.path.toLowerCase()) {
      cachedSitemap(site)
        .then((xml) => res.set('Cache-Control', 'public, max-age=300').type('application/xml').send(xml))
        .catch(next);
      return;
    }
    next();
  };
}

export const SITE_KEYS = SITES;
