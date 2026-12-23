import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { connectDatabase, dbIsUp } from './db.js';
import { seed } from './seed.js';
import { authRouter } from './routes/auth.js';
import { adminsRouter } from './routes/admins.js';
import { postsRouter } from './routes/posts.js';
import { mediaRouter } from './routes/media.js';
import { submissionsRouter } from './routes/submissions.js';
import { formsRouter } from './routes/forms.js';
import { settingsRouter } from './routes/settings.js';
import { terminalRouter } from './routes/terminal.js';
import { dashboardRouter } from './routes/dashboard.js';
import { publicRouter } from './routes/public.js';
import { pagesRouter } from './routes/pages.js';
import { taxonomiesRouter } from './routes/taxonomies.js';
import { authorsRouter } from './routes/authors.js';
import { seoRouter } from './routes/seo.js';
import { featuresRouter, loadFeatures } from './routes/features.js';
import { aiRouter } from './routes/ai.js';
import { featureOn, requireFeature } from './lib/features.js';
import { applySeo, applyTracking, llmsTxt, pagesSitemap, robotsTxt, seoStateNow, startSeoState, trackingConfigured } from './lib/seo.js';
import { fetchOriginal } from './lib/siteShell.js';
import { connectionsRouter, MCP_PATH, mcpUrl } from './routes/connections.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { MCP_SCOPE, oauthProvider } from './lib/oauth.js';
import { buildMcpServer } from './lib/mcp.js';
import { migrateAuthors } from './lib/authors.js';
import { Page } from './models/Page.js';
import { Revision } from './models/Revision.js';
import { AdminUser, effectivePermissions } from './models/AdminUser.js';
import { readSession, SESSION_COOKIE } from './lib/session.js';
import { PAGE_PATH, RESERVED_ROOTS, type SiteKey } from './lib/pageSchema.js';
import { FRAGMENT_HEADER, FRAGMENT_ROUTE, isFragmentToken, renderPage } from './lib/renderPage.js';
import { SHELL_HEADER } from './lib/siteShell.js';
import { getRendered, isKnownSitePage, isPublished, setRendered, startPageIndex } from './lib/pageIndex.js';
import { errorHandler, notFoundApi } from './middleware/error.js';
import { ah } from './lib/http.js';
import { navigationRouter } from './routes/navigation.js';
import { domainsRouter } from './routes/domains.js';
import { domainSyncRouter } from './routes/domainSync.js';
import { refreshHostMap, siteForHostname } from './lib/domains.js';
import { siteFilesRouter } from './routes/siteFiles.js';
import { redirectsRouter } from './routes/redirects.js';
import { preferencesRouter } from './routes/preferences.js';
import { searchRouter } from './routes/search.js';
import { storageRouter } from './routes/storage.js';
import { digestRouter } from './routes/digest.js';
import { startDigestScheduler } from './lib/digest.js';
import { applyNavigation, navigationActive, onNavigationChange, startNavigation } from './lib/navigation.js';
import { redirectMiddleware, startRedirects } from './lib/redirects.js';
import { loadSiteFiles, siteFilesMiddleware } from './lib/siteFiles.js';
import { adminIpGuard, blogEnabled, blogOffMiddleware, loadPreferences, maintenanceMiddleware } from './lib/preferences.js';
import { clearRendered } from './lib/pageIndex.js';

type AstroHandler = (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
  locals?: Record<string, unknown>,
) => Promise<void>;

const app = express();
app.disable('x-powered-by');
// Host Nginx sits in front: trust exactly one hop for req.ip / req.protocol.
app.set('trust proxy', 1);

app.use(
  helmet({
    // The blog renders the marketing site's header/footer, which load several
    // third-party scripts; a CSP here would have to mirror the static site's.
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
app.use(compression());

// ---------------------------------------------------------------------------
// MCP (AI connections): OAuth 2.1 endpoints at the site root, as MCP clients
// expect (/.well-known/*, /authorize, /token, /register, /revoke), and the MCP
// endpoint itself. The consent screen is the admin SPA at /admin/connect/<id>.
// ---------------------------------------------------------------------------
app.use(
  mcpAuthRouter({
    provider: oauthProvider,
    issuerUrl: new URL(config.publicUrl),
    resourceServerUrl: new URL(mcpUrl()),
    scopesSupported: [MCP_SCOPE],
    resourceName: 'PrintFast CMS',
    serviceDocumentationUrl: new URL(`${config.publicUrl}/admin/settings?tab=ai`),
  }),
);
const mcpAuth = requireBearerAuth({
  verifier: oauthProvider,
  requiredScopes: [MCP_SCOPE],
  resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(new URL(mcpUrl())),
});
// 16 MB: upload_media sends a file as base64 text.
app.post(MCP_PATH, mcpAuth, express.json({ limit: '16mb' }), ah(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!featureOn('mcp')) {
    return res.status(403).json({ jsonrpc: '2.0', error: { code: -32000, message: 'AI connections (MCP) are switched off in the CMS settings.' }, id: null });
  }
  // Stateless: a fresh server + transport per request, acting with the caller's token.
  const access = (req.auth!.extra?.access as string[] | null | undefined) ?? null;
  const server = buildMcpServer(req.auth!.token, access);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}));
app.all(MCP_PATH, (_req, res) => {
  res.set('Allow', 'POST').status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
});

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
const api = express.Router();
api.use(express.json({ limit: '4mb' }));
api.use(express.urlencoded({ extended: false, limit: '1mb' }));
api.use(cookieParser());
// Settings → Site preferences → Security: admin access from listed IPs only (when set).
api.use(adminIpGuard);
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

api.get('/health', (_req, res) => {
  res.status(dbIsUp() ? 200 : 503).json({ ok: dbIsUp(), db: dbIsUp() ? 'up' : 'down' });
});
api.use('/auth', authRouter);
api.use('/admins', adminsRouter);
api.use('/features', featuresRouter);
// Feature switches (Settings → Advanced) close whole API areas, not only menu items.
api.use('/posts', requireFeature('blog.posts'), postsRouter);
api.use('/media', requireFeature('media'), mediaRouter);
api.use('/submissions', requireFeature('forms'), submissionsRouter);
api.use('/forms', formsRouter);
api.use('/settings/terminal', terminalRouter);
api.use('/settings/storage', storageRouter);
api.use('/settings/digest', digestRouter);
api.use('/settings', settingsRouter);
api.use('/dashboard', dashboardRouter);
api.use('/public', publicRouter);
api.use('/pages', requireFeature('pages'), pagesRouter);
api.use('/taxonomies', requireFeature('blog.taxonomies'), taxonomiesRouter);
api.use('/authors', requireFeature('blog.authors'), authorsRouter);
api.use('/connections', connectionsRouter);
api.use('/seo', requireFeature('seo.overrides'), seoRouter);
api.use('/ai', requireFeature('openai'), aiRouter);
api.use('/navigation', requireFeature('navigation'), navigationRouter);
api.use('/domains', requireFeature('domains'), domainsRouter);
api.use('/site-files', requireFeature('seo'), siteFilesRouter);
api.use('/redirects', requireFeature('redirects'), redirectsRouter);
api.use('/preferences', preferencesRouter);
api.use('/search', searchRouter);
api.use(notFoundApi);
api.use(errorHandler);

// Host agent (deploy/remote/pf-domain-sync.sh): token-protected, loopback only, and mounted
// before the admin API so the session auth and the admin IP allow-list do not apply.
app.use('/api/cms/domains/sync', domainSyncRouter);
app.use('/api/cms', api);

// ---------------------------------------------------------------------------
// Uploaded media (VPS volume)
// ---------------------------------------------------------------------------
app.use(
  '/media',
  express.static(config.uploadsDir, {
    index: false,
    dotfiles: 'ignore',
    maxAge: '30d',
    immutable: true, // filenames are unique per upload
  }),
);
app.use('/media', (_req, res) => res.status(404).type('text/plain').send('Not found'));

// ---------------------------------------------------------------------------
// Admin portal SPA at /admin
// ---------------------------------------------------------------------------
const adminIndex = path.join(config.adminDist, 'index.html');
// Exact match only: Express's non-strict routing would also send /admin/ here and loop.
// Draft / live preview of a builder page, inside the real site's header and footer.
app.get('/admin/preview/:id', cookieParser(), ah(async (req, res) => {
  if (!(await previewer(req))) return res.redirect(302, `/admin/login?next=${encodeURIComponent(req.originalUrl)}`);
  let page = await Page.findById(String(req.params.id)).catch(() => null);
  if (!page) return res.status(404).type('text/plain').send('This page no longer exists.');
  // ?rev=<revision id>: how the page looked in that saved version.
  // ?section=<section id>: that one section only (the "live view" of a section).
  const revId = typeof req.query.rev === 'string' ? req.query.rev : '';
  const sectionId = typeof req.query.section === 'string' ? req.query.section : '';
  if (revId || sectionId) {
    const data = page.toObject() as Record<string, unknown>;
    if (revId) {
      const rev = await Revision.findOne({ _id: revId, entity: 'page', entityId: page._id }).catch(() => null);
      if (!rev) return res.status(404).type('text/plain').send('That version no longer exists (only the newest 20 are kept).');
      const snap = rev.snapshot as Record<string, unknown>;
      Object.assign(data, { title: snap.title ?? data.title, sections: snap.sections ?? [] });
    }
    if (sectionId) {
      const one = ((data.sections as Array<{ id?: string }>) ?? []).filter((s) => s.id === sectionId).map((s) => ({ ...s, hidden: false }));
      if (!one.length) return res.status(404).type('text/plain').send('That section is not on this page.');
      data.sections = one;
    }
    page = Page.hydrate(data);
  }
  const html = await renderPage(page, { preview: true, cmsOrigin: `${req.protocol}://${req.get('host')}` });
  if (!html) return res.status(502).type('text/plain').send('Could not load the website around this page. Try again in a minute.');
  sendPage(res, html, true);
}));

app.use((req, res, next) => (req.path === '/admin' ? res.redirect(301, '/admin/') : next()));
app.use('/admin', express.static(config.adminDist, { index: false, maxAge: '1y', immutable: true }));
// A regex, not '/admin/*': the pnpm-deployed node_modules can resolve Express 5,
// whose path-to-regexp rejects bare '*'. A regex works on Express 4 and 5.
app.get(/^\/admin\/.*/, (_req, res) => {
  if (!fs.existsSync(adminIndex)) return res.status(503).type('text/plain').send('Admin portal is not built.');
  res.set('Cache-Control', 'no-cache');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(adminIndex);
});

// ---------------------------------------------------------------------------
// Server-rendered blog at /blog (Astro, middleware mode)
// ---------------------------------------------------------------------------
async function mountBlog() {
  const entry = path.join(config.blogDist, 'server', 'entry.mjs');
  if (!fs.existsSync(entry)) {
    console.warn(`[cms] blog not built (${entry}) — /blog will answer 503`);
    app.use('/blog', (_req, res) => res.status(503).type('text/plain').send('Blog is not built.'));
    return;
  }
  const { handler } = (await import(pathToFileURL(entry).href)) as { handler: AstroHandler };
  app.use(
    '/blog',
    express.static(path.join(config.blogDist, 'client'), {
      index: false,
      redirect: false,
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}_astro${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }),
  );
  mountSeoFiles();
  mountPages(handler);
  // Not mounted at '/blog': Express would strip the prefix, and Astro routes on the full path.
  app.use((req, res, next) => (req.path === '/blog' || req.path.startsWith('/blog/') ? handler(req, res, next) : next()));
}

// ---------------------------------------------------------------------------
// Builder pages on print-fast.com and shop.print-fast.com
//
// Host Nginx sends page URLs to the CMS first and falls back to the static site
// on 404 (see scripts/render-nginx.mjs, "pagesFor"). So: answer a published CMS
// page, or a fast 404 for everything else. Drafts are previewed in the admin
// at /admin/preview/<id>.
// ---------------------------------------------------------------------------
// Custom domains added in Settings → Domains answer as the website they serve (lib/domains.ts).
// Canonical URLs, sitemaps and SEO keep pointing at the primary domains (config.siteOrigins).
const siteForHost = (req: express.Request): SiteKey => siteForHostname(req.hostname);

async function previewer(req: express.Request) {
  const session = readSession(req.cookies?.[SESSION_COOKIE]);
  if (!session) return null;
  const user = await AdminUser.findById(session.sub).catch(() => null);
  return user && user.status === 'active' && user.tokenVersion === session.v && effectivePermissions(user).includes('pages') ? user : null;
}

const sendPage = (res: express.Response, html: string, preview: boolean) => {
  // no-cache: browsers re-check on every visit (a cheap 304 via ETag), so saved changes show at once.
  res.set('Cache-Control', preview ? 'no-store' : 'public, no-cache');
  if (preview) res.set('X-Robots-Tag', 'noindex, nofollow');
  res.type('html').send(html);
};

const seoOn = () => seoStateNow()?.seo.enabled ?? false;

// Blog pages (cms/blog/src/middleware.ts) run through the same SEO pass, in-process.
(globalThis as Record<string, unknown>).__pfSeoTransform = (html: string, ctx: { path: string; fields: Record<string, unknown> | null }) =>
  applyNavigation(seoOn() ? applySeo(html, { site: 'main', path: ctx.path, fields: ctx.fields as never, templateTitle: false }) : applyTracking(html), 'main', ctx.path);

function mountSeoFiles() {
  // Custom robots.txt and the CMS sitemap (Settings → robots.txt & sitemap) come first.
  app.use(siteFilesMiddleware(siteForHost));
  // Off -> 404 -> Nginx serves the static site's own files.
  app.get('/robots.txt', ah(async (req, res, next) => {
    if (!seoOn() || req.get(SHELL_HEADER)) return next();
    res.set('Cache-Control', 'public, max-age=300').type('text/plain').send(robotsTxt(siteForHost(req)));
  }));
  app.get('/llms.txt', ah(async (req, res, next) => {
    if (!seoOn() || !seoStateNow()?.seo.llms.enabled || req.get(SHELL_HEADER)) return next();
    res.set('Cache-Control', 'public, max-age=300').type('text/markdown; charset=utf-8').send(await llmsTxt(siteForHost(req)));
  }));
  app.get('/pages-sitemap.xml', ah(async (req, res, next) => {
    if (req.get(SHELL_HEADER)) return next();
    res.set('Cache-Control', 'public, max-age=300').type('application/xml').send(await pagesSitemap(siteForHost(req)));
  }));
}

function mountPages(handler: AstroHandler) {
  // Section renderer used by lib/renderPage.ts over loopback only.
  app.use(FRAGMENT_ROUTE, (req, res, next) => {
    const token = req.get(FRAGMENT_HEADER);
    if (!isFragmentToken(token) || req.query.t !== token) return res.status(404).type('text/plain').send('Not found');
    req.url = FRAGMENT_ROUTE + req.url.slice(1);
    void handler(req, res, next);
  });

  app.use(ah(async (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.get(SHELL_HEADER)) return next();
    const slug = req.path.replace(/^\/+|\/+$/g, '').toLowerCase();
    const site = siteForHost(req);
    if (slug.split('/')[0] === 'lp') {
      // Landing pages stay hand-built (no builder pages, SEO or menus), but they get the tracking set in
      // Settings → Tracking & pixels in the HTML itself, like every other page.
      if (!trackingConfigured() || req.path !== `/${slug}/` || !PAGE_PATH.test(slug)) return next();
      const key = `track:${site}:${slug}`;
      let html = getRendered(key);
      if (!html) {
        const original = await fetchOriginal(site, req.path, false, 60_000);
        if (!original) return next();
        html = applyTracking(original);
        setRendered(key, html);
      }
      return sendPage(res, html, false);
    }
    if (slug && (!PAGE_PATH.test(slug) || RESERVED_ROOTS.includes(slug.split('/')[0]))) return next();
    if (!isPublished(site, slug)) {
      // A built-in page: serve the static original with live SEO, overrides and tracking.
      const path = slug ? `/${slug}/` : '/';
      // Also served when a menu of the site is managed in the CMS (Navigation), so the new menu shows.
      // Also when the blog is off: the page is served through the CMS so links to /blog leave its menus.
      // Also when tracking is set up (Settings → Tracking & pixels), so it is in the HTML even with SEO off.
      if ((!seoOn() && !navigationActive(site) && blogEnabled() && !trackingConfigured()) || req.path !== path || !isKnownSitePage(site, path)) return next();
      const key = `seo:${site}:${path}`;
      let html = getRendered(key);
      if (!html) {
        const original = await fetchOriginal(site, path, false, 60_000);
        if (!original) return next();
        html = applyNavigation(seoOn() ? applySeo(original, { site, path }) : applyTracking(original), site, path);
        setRendered(key, html);
      }
      return sendPage(res, html, false);
    }
    if (!req.path.endsWith('/')) return res.redirect(301, `/${slug}/${req.originalUrl.slice(req.path.length)}`);

    const key = `${site}:${slug}`;
    let html = getRendered(key);
    if (!html) {
      const page = await Page.findOne({ site, slug, status: 'published' });
      if (!page) return next();
      html = await renderPage(page, { preview: false });
      if (!html) return next(); // shell unavailable: let Nginx serve the static page
      setRendered(key, html);
    }
    sendPage(res, html, false);
  }));
}

/** CMS-internal and non-page requests that redirects and maintenance mode never touch. */
function internalRequest(req: express.Request) {
  return (
    !!req.get(SHELL_HEADER) ||
    !!req.get(FRAGMENT_HEADER) ||
    req.path.startsWith(FRAGMENT_ROUTE) ||
    /^\/(admin|api|media|_astro)(\/|$)/.test(req.path) ||
    req.path.startsWith('/.well-known/')
  );
}

async function main() {
  await connectDatabase();
  await seed();
  await loadFeatures();
  await migrateAuthors().catch((err) => console.warn('[cms] author migration failed:', err?.message ?? err));
  startSeoState();
  startNavigation();
  onNavigationChange(clearRendered);
  startRedirects();
  startDigestScheduler();
  await loadSiteFiles().catch((err) => console.warn('[cms] site files load failed:', err?.message ?? err));
  await refreshHostMap().catch((err) => console.warn('[cms] domain map load failed:', err?.message ?? err));
  await loadPreferences().catch((err) => console.warn('[cms] preferences load failed:', err?.message ?? err));
  // Before the blog and pages: maintenance mode (503), then redirects.
  app.use(maintenanceMiddleware(internalRequest, () => seoStateNow()?.seo.siteName || 'PrintFast'));
  app.use(redirectMiddleware(siteForHost, internalRequest));
  // Settings → Blog off: /blog answers 404 (the CMS's own fragment requests still pass).
  app.use(blogOffMiddleware(internalRequest, () => seoStateNow()?.seo.siteName || 'PrintFast'));
  await mountBlog();
  startPageIndex();
  app.use((_req, res) => res.status(404).type('text/plain').send('Not found'));
  app.listen(config.port, () => console.log(`[cms] listening on :${config.port}`));
}

main().catch((err) => {
  console.error('[cms] fatal', err);
  process.exit(1);
});
