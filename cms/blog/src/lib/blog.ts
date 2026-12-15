// Small view helpers shared by every blog page: paths, dates, caching, paging.
import type { AstroGlobal } from 'astro';
import { SITE } from '@data/site';

export const PAGE_SIZE = 12;
export const BLOG_BASE = '/blog';
export const BLOG_TITLE = 'PrintFast Blog';
export const BLOG_DESCRIPTION =
  'Marketing ideas for home-service businesses: SEO, Google Ads, social media, direct mail and websites that turn homeowners into booked jobs.';

/** Public origin used for canonicals, feeds and sitemaps (https://print-fast.com). */
export const ORIGIN = (SITE.orgUrl || SITE.url || 'https://print-fast.com').replace(/\/+$/, '');

/** Kebab-case slug, matching the API's category slugs. */
export const slugify = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Undo a slug well enough for a heading when the real name is unknown. */
export const unslugify = (slug: string): string =>
  slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

// Trailing-slash URLs, always.
export const blogHome = () => `${BLOG_BASE}/`;
export const postPath = (slug: string) => `${BLOG_BASE}/${encodeURIComponent(slug)}/`;
export const categoryPath = (nameOrSlug: string) => `${BLOG_BASE}/category/${encodeURIComponent(slugify(nameOrSlug))}/`;
export const tagPath = (tag: string) => `${BLOG_BASE}/tag/${encodeURIComponent(slugify(tag))}/`;
export const absolute = (path: string) => new URL(path, `${ORIGIN}/`).toString();

/** Absolute URL for an image that may be a site-relative path (/media/..., /images/...). */
export const absoluteImage = (src: string | null | undefined) => (src ? absolute(src) : undefined);

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "Jul 23, 2025" */
export const formatDate = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dateFormatter.format(d);
};

/** Read ?page= as a positive integer (1 when missing or junk). */
export const readPage = (url: URL): number => {
  const n = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 10_000) : 1;
};

export type CacheMode = 'public' | 'no-store';

export const setCache = (Astro: AstroGlobal, mode: CacheMode) => {
  Astro.response.headers.set('Cache-Control', mode === 'public' ? 'public, max-age=60' : 'no-store');
};

/** Page numbers to show, with `null` for an ellipsis gap: 1 … 4 5 6 … 12 */
export const pageWindow = (current: number, totalPages: number): (number | null)[] => {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, current - 1, current, current + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(null);
    out.push(p);
  });
  return out;
};

/** Build a listing URL that keeps the other query params (e.g. search). */
export const withPage = (basePath: string, page: number, params: Record<string, string | undefined> = {}) => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  if (page > 1) qs.set('page', String(page));
  const s = qs.toString();
  return s ? `${basePath}?${s}` : basePath;
};

export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** decodeURIComponent that never throws (route params may already be decoded). */
export const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};
