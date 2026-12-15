// /blog/sitemap.xml — the blog home, every published post, category, author and
// archive month, plus the published builder pages (print-fast.com/<slug>/)
// managed in the CMS.
import type { APIRoute } from 'astro';
import { getArchive, getAuthors, getCategories, getFullSitemap } from '../lib/cms';
import { absolute, archivePath, authorPath, authorsPath, blogHome, categoryPath, escapeXml, postPath } from '../lib/blog';

const urlEntry = (loc: string, lastmod?: string) =>
  `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ''}\n  </url>`;

export const GET: APIRoute = async () => {
  try {
    const [{ posts, pages }, categories, authors, archive] = await Promise.all([
      getFullSitemap(),
      getCategories().catch(() => []),
      getAuthors().catch(() => []),
      getArchive().catch(() => []),
    ]);
    const newest = posts.map((p) => p.updatedAt).sort().at(-1);
    const live = authors.filter((a) => a.count > 0);
    const entries = [
      urlEntry(absolute(blogHome()), newest),
      ...posts.map((p) => urlEntry(absolute(postPath(p.slug)), p.updatedAt)),
      ...categories.filter((c) => c.count > 0).map((c) => urlEntry(absolute(categoryPath(c.slug)))),
      ...(live.length ? [urlEntry(absolute(authorsPath()))] : []),
      ...live.map((a) => urlEntry(absolute(authorPath(a.slug)))),
      ...(archive.length ? [urlEntry(absolute(archivePath()))] : []),
      ...archive.filter((m) => m.count > 0).map((m) => urlEntry(absolute(archivePath(m.year, m.month)))),
      ...pages.map((p) => urlEntry(absolute(p.path), p.updatedAt)),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`;
    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    console.error('[blog] sitemap failed:', err instanceof Error ? err.message : err);
    return new Response('Sitemap temporarily unavailable', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
    });
  }
};
