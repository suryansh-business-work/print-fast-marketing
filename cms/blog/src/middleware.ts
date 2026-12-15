// Canonical URLs always end in a slash: /blog -> /blog/, /blog/my-post -> /blog/my-post/.
// Files (sitemap.xml, rss.xml, /_astro/*.js) are left alone.
import { defineMiddleware } from 'astro:middleware';

type SeoHook = (html: string, ctx: { path: string; fields: Record<string, string | boolean> | null }) => string;

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;
  const last = pathname.split('/').pop() ?? '';
  const isFile = last.includes('.');
  const isInternal = pathname.includes('/_astro/') || pathname.includes('/@') || pathname.includes('/_image');
  if (!pathname.endsWith('/') && !isFile && !isInternal && ['GET', 'HEAD'].includes(context.request.method)) {
    return new Response(null, {
      status: 301,
      headers: { Location: `${pathname}/${search}`, 'Cache-Control': 'public, max-age=3600' },
    });
  }
  const res = await next();
  // Site-wide SEO & GEO, URL overrides and tracking from the CMS server (same process).
  // Absent when the blog runs on its own (astro dev): pages are served as built.
  const hook = (globalThis as { __pfSeoTransform?: SeoHook }).__pfSeoTransform;
  if (!hook || res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('text/html') || pathname.includes('/cms-fragment/')) {
    return res;
  }
  const original = await res.text();
  let html = original;
  try {
    html = hook(original, { path: pathname, fields: context.locals.pfSeo ?? null });
  } catch (err) {
    console.warn('[blog] SEO pass failed:', err);
  }
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(html, { status: res.status, headers });
});
