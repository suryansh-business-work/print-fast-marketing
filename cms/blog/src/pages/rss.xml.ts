// /blog/rss.xml — RSS 2.0 feed of the newest posts (count: Settings → Site preferences), written by hand (no deps).
import type { APIRoute } from 'astro';
import { listPosts } from '../lib/cms';
import { BLOG_DESCRIPTION, BLOG_TITLE, absolute, blogPrefs, absoluteImage, blogHome, escapeXml, postAuthors, postPath } from '../lib/blog';

const rfc822 = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : new Date();
  return (Number.isNaN(d.getTime()) ? new Date() : d).toUTCString();
};

export const GET: APIRoute = async () => {
  const prefs = blogPrefs();
  // Settings → Site preferences → RSS feed off: 404 (the CMS sends visitors on).
  if (!prefs.rssEnabled) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  try {
    const { items } = await listPosts({ limit: prefs.rssItems });
    const feedUrl = absolute('/blog/rss.xml');

    const itemsXml = items
      .map((p) => {
        const link = absolute(postPath(p.slug));
        const image = absoluteImage(p.coverImage);
        return [
          '    <item>',
          `      <title>${escapeXml(p.title)}</title>`,
          `      <link>${escapeXml(link)}</link>`,
          `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
          `      <pubDate>${rfc822(p.publishedAt ?? p.createdAt)}</pubDate>`,
          ...postAuthors(p).map((a) => `      <dc:creator>${escapeXml(a.name)}</dc:creator>`),
          ...p.categories.map((c) => `      <category>${escapeXml(c)}</category>`),
          `      <description>${escapeXml(p.seoDescription || p.excerpt || '')}</description>`,
          image ? `      <enclosure url="${escapeXml(image)}" length="0" type="${/\.png($|\?)/i.test(image) ? 'image/png' : /\.webp($|\?)/i.test(image) ? 'image/webp' : 'image/jpeg'}" />` : '',
          '    </item>',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${escapeXml(BLOG_TITLE)}</title>
    <link>${escapeXml(absolute(blogHome()))}</link>
    <description>${escapeXml(BLOG_DESCRIPTION)}</description>
    <language>en-us</language>
    <lastBuildDate>${rfc822(items[0]?.updatedAt)}</lastBuildDate>
    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>
`;
    return new Response(xml, {
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    console.error('[blog] rss failed:', err instanceof Error ? err.message : err);
    return new Response('Feed temporarily unavailable', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
    });
  }
};
