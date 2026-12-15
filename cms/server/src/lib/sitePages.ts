import { config } from '../config.js';

// The hand-built Astro sites publish their pages in sitemap-0.xml. The Pages
// screen lists them read-only, and new CMS pages may not reuse one of their
// paths on print-fast.com (nginx would serve the static page first).
export interface SitePage {
  site: string;
  url: string;
  path: string;
  title: string;
}

const TTL_MS = 10 * 60 * 1000;
let cache: { at: number; pages: SitePage[]; errors: string[] } | null = null;

const titleFor = (path: string) => {
  if (path === '/') return 'Home';
  const last = path.replace(/\/+$/, '').split('/').pop() ?? '';
  return last.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

export async function sitePages(force = false): Promise<{ pages: SitePage[]; errors: string[] }> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache;
  const pages: SitePage[] = [];
  const errors: string[] = [];
  await Promise.all(
    config.siteSitemaps.map(async ({ site, url }) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/xml' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const xml = await res.text();
        for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
          const loc = m[1].replace(/&amp;/g, '&');
          const path = new URL(loc).pathname;
          pages.push({ site, url: loc, path, title: titleFor(path) });
        }
      } catch (err) {
        errors.push(`${site}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );
  pages.sort((a, b) => a.site.localeCompare(b.site) || a.path.localeCompare(b.path));
  // Keep the last good list if every fetch failed (e.g. a blip while deploying).
  if (!pages.length && cache?.pages.length) return { pages: cache.pages, errors };
  cache = { at: Date.now(), pages, errors };
  return cache;
}

/** The built-in page at /<slug>/ on that site, if there is one. */
export async function findSitePage(site: string, slug: string): Promise<SitePage | undefined> {
  const { pages } = await sitePages();
  const want = slug ? `/${slug}/` : '/';
  return pages.find((p) => p.site === site && (p.path === want || p.path === want.replace(/\/$/, '')));
}
