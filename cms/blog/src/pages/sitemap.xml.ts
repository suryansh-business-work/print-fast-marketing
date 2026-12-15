// /blog/sitemap.xml — the blog home, every published post and every category.
import type { APIRoute } from 'astro';
import { getCategories, getSitemap } from '../lib/cms';
import { absolute, blogHome, categoryPath, escapeXml, postPath } from '../lib/blog';

const urlEntry = (loc: string, lastmod?: string) =>
  `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ''}\n  </url>`;

export const GET: APIRoute = async () => {
  try {
    const [posts, categories] = await Promise.all([getSitemap(), getCategories().catch(() => [])]);
    const newest = posts.map((p) => p.updatedAt).sort().at(-1);
    const entries = [
      urlEntry(absolute(blogHome()), newest),
      ...posts.map((p) => urlEntry(absolute(postPath(p.slug)), p.updatedAt)),
      ...categories.filter((c) => c.count > 0).map((c) => urlEntry(absolute(categoryPath(c.slug)))),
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
