import { parse, type HTMLElement } from 'node-html-parser';
import { config } from '../config.js';
import { escapeHtml } from './text.js';
import type { SiteKey } from './pageSchema.js';

// ---------------------------------------------------------------------------
// Builder pages are served inside the live hand-built site: the CMS fetches the
// original page (or the site's home page, for new pages) from the static
// container and swaps only <main>. Header, footer, fonts, analytics and the
// page's own CSS/JS therefore always match the latest deploy.
//
// Host Nginx sends page URLs to the CMS first and falls back to the static site
// when the CMS answers 404. A request carrying SHELL_HEADER always gets that 404,
// which is how the CMS reads the original page through the public URL.
// ---------------------------------------------------------------------------
export const SHELL_HEADER = 'x-pf-shell';

const PARSE_OPTS = {
  lowerCaseTagName: false,
  comment: true,
  blockTextElements: { script: true, noscript: true, style: true, pre: true },
} as const;

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; html: string | null }>();

export const originUrl = (site: SiteKey, path: string) => `${config.siteOrigins[site]}${path}`;

/** The hand-built page's HTML, or null if the site has no page there. */
export async function fetchOriginal(site: SiteKey, path: string, fresh = false, maxAgeMs = TTL_MS): Promise<string | null> {
  const key = `${site}:${path}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < maxAgeMs) return hit.html;
  let html: string | null = null;
  try {
    const res = await fetch(originUrl(site, path), {
      headers: { [SHELL_HEADER]: '1', Accept: 'text/html', 'User-Agent': 'PrintFast-CMS/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('text/html')) html = await res.text();
  } catch (err) {
    console.warn(`[cms] could not load ${originUrl(site, path)}:`, err instanceof Error ? err.message : err);
    // Keep serving the last good copy through a blip.
    if (hit?.html) return hit.html;
  }
  cache.set(key, { at: Date.now(), html });
  return html;
}

export const parseHtml = (html: string) => parse(html, PARSE_OPTS);

const INTERACTIVE = 'astro-island, script, form, input, select, textarea, button[type="submit"]';

/** Identifies one top-level block of <main> across deploys. */
export const signatureOf = (el: HTMLElement) =>
  `${el.rawTagName?.toLowerCase()}#${el.getAttribute('id') ?? ''}.${(el.getAttribute('class') ?? '').trim()}`.slice(0, 400);

const labelOf = (el: HTMLElement, i: number) => {
  const h = el.querySelector('h1, h2, h3, h4');
  const text = (h?.text ?? el.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 160) : `Section ${i + 1}`;
};

const mainOf = (root: HTMLElement) => root.querySelector('main');

/** Top-level blocks of <main>; a lone wrapper element is unwrapped. */
function blocksOf(main: HTMLElement): HTMLElement[] {
  let kids = main.childNodes.filter((n): n is HTMLElement => n.nodeType === 1);
  while (kids.length === 1 && kids[0].querySelectorAll('section').length > 1 && kids[0].rawTagName?.toLowerCase() !== 'section') {
    kids = kids[0].childNodes.filter((n): n is HTMLElement => n.nodeType === 1);
  }
  return kids;
}

const meta = (root: HTMLElement, sel: string) => root.querySelector(sel)?.getAttribute('content')?.trim() ?? '';

export interface ImportedPage {
  title: string;
  seoTitle: string;
  seoDescription: string;
  ogImage: string;
  noindex: boolean;
  sections: Array<Record<string, unknown>>;
}

/** Turn a live hand-built page into builder data: one `html` section per block of <main>. */
export function importFromHtml(html: string, makeId: () => string): ImportedPage {
  const root = parseHtml(html);
  const main = mainOf(root);
  if (!main) throw new Error('The page has no <main> element to import');
  const docTitle = (root.querySelector('title')?.text ?? '').replace(/\s+/g, ' ').trim();
  const h1 = (main.querySelector('h1')?.text ?? '').replace(/\s+/g, ' ').trim();
  const sections = blocksOf(main).map((el, i) => ({
    id: makeId(),
    type: 'html',
    hidden: false,
    background: 'white',
    anchor: '',
    label: labelOf(el, i),
    html: el.toString(),
    locked: !!el.querySelector(INTERACTIVE) || ['astro-island', 'script', 'form'].includes(el.rawTagName?.toLowerCase() ?? ''),
    signature: signatureOf(el),
  }));
  return {
    title: (h1 || docTitle.split('|')[0] || 'Untitled page').slice(0, 160),
    seoTitle: docTitle.slice(0, 70),
    seoDescription: meta(root, 'meta[name="description"]').slice(0, 200),
    ogImage: meta(root, 'meta[property="og:image"]').slice(0, 1000),
    noindex: /noindex/i.test(meta(root, 'meta[name="robots"]')),
    sections,
  };
}

export interface ComposeInput {
  shellHtml: string;
  /** True when the shell is the original of this very page (imported pages). */
  sameDocument: boolean;
  /** Rendered blocks in page order. Locked blocks are looked up by signature in the shell. */
  blocks: Array<{ html: string } | { lockedSignature: string; fallback: string }>;
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  noindex: boolean;
  /** <link>/<style> tags the builder sections need (from the Astro fragment). */
  extraHead: string;
  previewBanner: string | null;
}

function setMeta(head: HTMLElement, attr: 'name' | 'property', key: string, value: string) {
  const el = head.querySelector(`meta[${attr}="${key}"]`);
  if (!value) return;
  if (el) el.setAttribute('content', value);
  else head.insertAdjacentHTML('beforeend', `<meta ${attr}="${key}" content="${escapeHtml(value)}">`);
}

/** The shell document with <main> replaced and the head pointed at the CMS page. */
export function compose(input: ComposeInput): string {
  const root = parseHtml(input.shellHtml);
  const head = root.querySelector('head');
  const main = mainOf(root);
  if (!head || !main) throw new Error('The site page has no <head> or <main>');

  const live = new Map(blocksOf(main).map((el) => [signatureOf(el), el.toString()]));
  const body = input.blocks
    .map((b) => ('html' in b ? b.html : live.get(b.lockedSignature) ?? b.fallback))
    .join('\n');
  main.set_content(body, PARSE_OPTS);

  const title = head.querySelector('title');
  if (title) title.set_content(escapeHtml(input.title));
  else head.insertAdjacentHTML('afterbegin', `<title>${escapeHtml(input.title)}</title>`);
  setMeta(head, 'name', 'description', input.description);
  setMeta(head, 'property', 'og:title', input.title);
  setMeta(head, 'property', 'og:description', input.description);
  setMeta(head, 'property', 'og:url', input.canonical);
  setMeta(head, 'property', 'og:image', input.ogImage);
  setMeta(head, 'name', 'twitter:title', input.title);
  setMeta(head, 'name', 'twitter:description', input.description);
  setMeta(head, 'name', 'twitter:image', input.ogImage);
  const canonical = head.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', input.canonical);
  else head.insertAdjacentHTML('beforeend', `<link rel="canonical" href="${escapeHtml(input.canonical)}">`);
  head.querySelectorAll('meta[name="robots"]').forEach((m) => m.remove());
  head.insertAdjacentHTML(
    'beforeend',
    `<meta name="robots" content="${input.noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'}">`,
  );
  // Structured data of another page (the home page shell) would describe the wrong page.
  if (!input.sameDocument) root.querySelectorAll('script[type="application/ld+json"]').forEach((s) => s.remove());
  if (input.extraHead) head.insertAdjacentHTML('beforeend', input.extraHead);

  if (input.previewBanner) {
    const bodyEl = root.querySelector('body');
    bodyEl?.insertAdjacentHTML('afterbegin', input.previewBanner);
  }
  const out = root.toString();
  return /^\s*<!doctype/i.test(out) ? out : `<!DOCTYPE html>\n${out}`;
}
