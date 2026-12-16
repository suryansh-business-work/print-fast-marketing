// Small view helpers shared by every blog page: paths, dates, caching, paging.
import type { AstroGlobal } from 'astro';
import { SITE } from '@data/site';
import type { AuthorSocial, Post } from './cms';

export const PAGE_SIZE = 12;

/**
 * Reading options from Settings → Site preferences. The CMS server, which runs this
 * blog in-process, publishes them on globalThis.__pfBlogPrefs; on its own (astro dev)
 * the defaults apply.
 */
export interface BlogPrefs {
  postsPerPage: number;
  relatedPosts: number;
  showReadingTime: boolean;
  rssEnabled: boolean;
  rssItems: number;
}
export const blogPrefs = (): BlogPrefs => {
  const fromCms = (globalThis as { __pfBlogPrefs?: () => Partial<BlogPrefs> }).__pfBlogPrefs?.() ?? {};
  return { postsPerPage: PAGE_SIZE, relatedPosts: 3, showReadingTime: true, rssEnabled: true, rssItems: 20, ...fromCms };
};
/** Posts per listing page. */
export const pageSize = () => blogPrefs().postsPerPage;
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
export const authorPath = (slug: string) => `${BLOG_BASE}/author/${encodeURIComponent(slugify(slug))}/`;
export const authorsPath = () => `${BLOG_BASE}/authors/`;
export const searchPath = (q?: string) => (q ? `${BLOG_BASE}/search/?q=${encodeURIComponent(q)}` : `${BLOG_BASE}/search/`);
export const pad2 = (n: number) => String(n).padStart(2, '0');
/** /blog/archive/, /blog/archive/2026/, /blog/archive/2026/03/ */
export const archivePath = (year?: number, month?: number) =>
  year ? `${BLOG_BASE}/archive/${year}/${month ? `${pad2(month)}/` : ''}` : `${BLOG_BASE}/archive/`;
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

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 3 -> "March" */
export const monthName = (month: number) => MONTHS[month - 1] ?? '';

/** plural(3, "article") -> "3 articles" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
// Authors
// ---------------------------------------------------------------------------

/** What the views need to show a byline; `slug` is null for legacy/fallback names. */
export interface DisplayAuthor {
  name: string;
  slug: string | null;
  role: string;
  bio: string;
  avatar: string;
  website: string;
  social: AuthorSocial;
}

const NO_SOCIAL: AuthorSocial = { linkedin: '', twitter: '', facebook: '', instagram: '' };

/** A post's authors in order, falling back to `authorName` and then "PrintFast Team". */
export const postAuthors = (post: Pick<Post, 'authors' | 'authorName'>): DisplayAuthor[] => {
  const list = (post.authors ?? []).filter((a) => a && a.name);
  if (list.length) {
    return list.map((a) => ({
      name: a.name,
      slug: a.slug || null,
      role: a.role ?? '',
      bio: a.bio ?? '',
      avatar: a.avatar ?? '',
      website: a.website ?? '',
      social: { ...NO_SOCIAL, ...(a.social ?? {}) },
    }));
  }
  return [{ name: post.authorName?.trim() || 'PrintFast Team', slug: null, role: '', bio: '', avatar: '', website: '', social: NO_SOCIAL }];
};

/** "Ann" · "Ann and Bo" · "Ann, Bo and Cy" */
export const joinNames = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** "Jane Doe" -> "JD" */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'PF';

/** Turn a stored handle or URL into a profile link (CMS editors type either). */
export const socialLinks = (social: AuthorSocial, website = '') => {
  const url = (value: string, base: string) => {
    const v = value.trim();
    if (!v) return '';
    if (/^https?:\/\//i.test(v)) return v;
    if (/^[\w.-]+\.[a-z]{2,}\//i.test(v)) return `https://${v}`;
    return `${base}${v.replace(/^@/, '')}`;
  };
  return [
    { key: 'website', label: 'Website', icon: 'fa-solid fa-globe', href: website ? url(website, 'https://') : '' },
    { key: 'linkedin', label: 'LinkedIn', icon: 'fa-brands fa-linkedin-in', href: url(social.linkedin, 'https://www.linkedin.com/in/') },
    { key: 'twitter', label: 'X (Twitter)', icon: 'fa-brands fa-x-twitter', href: url(social.twitter, 'https://x.com/') },
    { key: 'facebook', label: 'Facebook', icon: 'fa-brands fa-facebook-f', href: url(social.facebook, 'https://www.facebook.com/') },
    { key: 'instagram', label: 'Instagram', icon: 'fa-brands fa-instagram', href: url(social.instagram, 'https://www.instagram.com/') },
  ].filter((l) => l.href);
};

// ---------------------------------------------------------------------------
// Search highlighting
// ---------------------------------------------------------------------------

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Split text into plain and matching parts; render the hits in <mark>. No HTML involved. */
export const highlightParts = (text: string, query: string | undefined): { text: string; hit: boolean }[] => {
  const terms = [...new Set((query ?? '').trim().split(/\s+/).filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  if (!text || !terms.length) return [{ text, hit: false }];
  const rx = new RegExp(`(${terms.map(escapeRegex).join('|')})`, 'gi');
  const lower = new Set(terms.map((t) => t.toLowerCase()));
  return text
    .split(rx)
    .filter(Boolean)
    .map((part) => ({ text: part, hit: lower.has(part.toLowerCase()) }));
};

/** decodeURIComponent that never throws (route params may already be decoded). */
export const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};
