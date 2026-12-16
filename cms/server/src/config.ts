import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));

// One .env at the monorepo root feeds every app: walk up until we find it.
for (let dir = here, i = 0; i < 6; i++, dir = path.dirname(dir)) {
  const file = path.join(dir, '.env');
  if (fs.existsSync(file)) {
    dotenv.config({ path: file });
    break;
  }
}

const env = (key: string, fallback = ''): string => (process.env[key] ?? '').trim() || fallback;
const isProd = env('NODE_ENV') === 'production';

// Server source sits at cms/server/{src,dist}; the sibling apps build next to it.
const cmsRoot = path.resolve(here, '..', '..');

const jwtSecret = env('CMS_JWT_SECRET');
if (isProd && jwtSecret.length < 32) {
  throw new Error('CMS_JWT_SECRET must be set (32+ chars) in production');
}

export const config = {
  isProd,
  // Not PORT: the shared root .env already uses PORT for the ROAS API.
  port: Number(env('CMS_PORT', '9004')),
  mongoUri: env('CMS_MONGODB_URI', 'mongodb://127.0.0.1:27017/printfast_cms'),
  jwtSecret: jwtSecret || 'dev-only-insecure-secret-change-me-0123456789',
  sessionDays: 7,
  /** Public origin used to build links inside e-mails. */
  publicUrl: env('CMS_PUBLIC_URL', 'https://print-fast.com').replace(/\/+$/, ''),
  uploadsDir: path.resolve(env('CMS_UPLOADS_DIR', path.join(cmsRoot, 'server', 'uploads'))),
  adminDist: path.resolve(env('CMS_ADMIN_DIST', path.join(cmsRoot, 'admin', 'dist'))),
  blogDist: path.resolve(env('CMS_BLOG_DIST', path.join(cmsRoot, 'blog', 'dist'))),
  corsOrigins: env(
    'CMS_CORS_ORIGINS',
    'https://print-fast.com,https://www.print-fast.com,https://shop.print-fast.com,http://localhost:9000,http://localhost:9001',
  )
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  /** Sitemaps of the hand-built sites, listed read-only on the Pages screen (site|url, comma separated). */
  siteSitemaps: env(
    'CMS_SITE_SITEMAPS',
    'main|https://print-fast.com/sitemap-0.xml,shop|https://shop.print-fast.com/sitemap-0.xml',
  )
    .split(',')
    .map((pair) => pair.split('|').map((s) => s.trim()))
    .filter(([site, url]) => site && url)
    .map(([site, url]) => ({ site, url })),
  /**
   * Public IP of the web server, shown as the A / AAAA record value in Settings → Domains.
   * Empty: resolved at runtime from the main site's own A record (lib/domains.ts).
   */
  serverIpv4: env('CMS_SERVER_IPV4'),
  serverIpv6: env('CMS_SERVER_IPV6'),
  /**
   * Shared secret of the host agent (deploy/remote/pf-domain-sync.sh) that configures Nginx + SSL
   * for custom domains. provision.sh creates it in /etc/pf/domain-sync.token. Empty: agent endpoints refuse.
   */
  domainSyncToken: env('CMS_DOMAIN_SYNC_TOKEN'),
  /** Origins of the hand-built sites. Builder pages are composed inside their live header/footer. */
  siteOrigins: {
    main: env('CMS_MAIN_ORIGIN', 'https://print-fast.com').replace(/\/+$/, ''),
    shop: env('CMS_SHOP_ORIGIN', 'https://shop.print-fast.com').replace(/\/+$/, ''),
  },
  seed: {
    adminEmail: env('CMS_ADMIN_EMAIL').toLowerCase(),
    adminPassword: env('CMS_ADMIN_PASSWORD'),
    adminName: env('CMS_ADMIN_NAME', 'PrintFast Admin'),
    smtp: {
      host: env('CMS_SMTP_HOST'),
      port: Number(env('CMS_SMTP_PORT', '587')),
      user: env('CMS_SMTP_USER'),
      pass: env('CMS_SMTP_PASS'),
      fromName: env('CMS_SMTP_FROM_NAME', 'PrintFast'),
    },
  },
};
