// Canonical URLs always end in a slash: /blog -> /blog/, /blog/my-post -> /blog/my-post/.
// Files (sitemap.xml, rss.xml, /_astro/*.js) are left alone.
import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware((context, next) => {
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
  return next();
});
