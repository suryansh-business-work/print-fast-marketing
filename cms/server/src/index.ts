import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type RequestHandler } from 'express';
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
import { dashboardRouter } from './routes/dashboard.js';
import { publicRouter } from './routes/public.js';
import { errorHandler, notFoundApi } from './middleware/error.js';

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
// API
// ---------------------------------------------------------------------------
const api = express.Router();
api.use(express.json({ limit: '4mb' }));
api.use(express.urlencoded({ extended: false, limit: '1mb' }));
api.use(cookieParser());
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

api.get('/health', (_req, res) => {
  res.status(dbIsUp() ? 200 : 503).json({ ok: dbIsUp(), db: dbIsUp() ? 'up' : 'down' });
});
api.use('/auth', authRouter);
api.use('/admins', adminsRouter);
api.use('/posts', postsRouter);
api.use('/media', mediaRouter);
api.use('/submissions', submissionsRouter);
api.use('/forms', formsRouter);
api.use('/settings', settingsRouter);
api.use('/dashboard', dashboardRouter);
api.use('/public', publicRouter);
api.use(notFoundApi);
api.use(errorHandler);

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
app.use((req, res, next) => (req.path === '/admin' ? res.redirect(301, '/admin/') : next()));
app.use('/admin', express.static(config.adminDist, { index: false, maxAge: '1y', immutable: true }));
app.get('/admin/*', (_req, res) => {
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
  const { handler } = (await import(pathToFileURL(entry).href)) as { handler: RequestHandler };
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
  // Not mounted at '/blog': Express would strip the prefix, and Astro routes on the full path.
  app.use((req, res, next) => (req.path === '/blog' || req.path.startsWith('/blog/') ? handler(req, res, next) : next()));
}

async function main() {
  await connectDatabase();
  await seed();
  await mountBlog();
  app.use((_req, res) => res.status(404).type('text/plain').send('Not found'));
  app.listen(config.port, () => console.log(`[cms] listening on :${config.port}`));
}

main().catch((err) => {
  console.error('[cms] fatal', err);
  process.exit(1);
});
