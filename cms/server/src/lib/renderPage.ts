import crypto from 'node:crypto';
import { config } from '../config.js';
import { serializePage, type PageDoc } from '../models/Page.js';
import { compose, fetchOriginal, originUrl } from './siteShell.js';
import { applySeo } from './seo.js';
import { applyNavigation } from './navigation.js';
import { pickSeo } from './seoSchema.js';
import { videoEmbedUrl, type SiteKey } from './pageSchema.js';

// ---------------------------------------------------------------------------
// Builder sections are rendered by the Astro app (cms/blog, route
// /blog/cms-fragment/) so they share the site's components and Tailwind build.
// The section data travels in-process: it is parked on globalThis under a
// one-time token, and the Astro route is fetched over loopback with that token.
// ---------------------------------------------------------------------------
export const FRAGMENT_ROUTE = '/blog/cms-fragment/';
export const FRAGMENT_HEADER = 'x-pf-fragment';

type Section = Record<string, unknown> & { id: string; type: string };
const parked: Map<string, Section[]> = ((globalThis as Record<string, unknown>).__pfCmsFragments ??= new Map()) as Map<string, Section[]>;

export const isFragmentToken = (t: unknown) => typeof t === 'string' && parked.has(t);

async function renderFragment(sections: Section[]): Promise<{ head: string; blocks: Map<string, string> }> {
  const blocks = new Map<string, string>();
  if (!sections.length) return { head: '', blocks };
  const token = crypto.randomBytes(18).toString('hex');
  parked.set(token, sections);
  try {
    const res = await fetch(`http://127.0.0.1:${config.port}${FRAGMENT_ROUTE}?t=${token}`, {
      headers: { [FRAGMENT_HEADER]: token },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`fragment render failed (${res.status})`);
    const html = await res.text();
    for (const m of html.matchAll(/<!--pf:([\w-]+)-->([\s\S]*?)<!--\/pf:\1-->/g)) blocks.set(m[1], m[2]);
    // Stylesheets / scripts Astro emitted for the components (it has no <head> to put them in).
    const head = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>|<style[\s\S]*?<\/style>|<script type="module"[\s\S]*?<\/script>/g)]
      .map((m) => m[0])
      .join('\n');
    return { head, blocks };
  } finally {
    parked.delete(token);
  }
}

// ---------------------------------------------------------------------------
// Live editor (GrapesJS) canvas: every section rendered on its own, builder
// sections with data-pf-field markers so the editor can map edits back to the
// typed fields. The live site never gets these markers (no `editor` flag).
// ---------------------------------------------------------------------------
export interface CanvasSection {
  id: string;
  type: string;
  hidden: boolean;
  locked: boolean;
  label: string;
  html: string;
}

const TYPE_LABELS: Record<string, string> = {
  hero: 'Hero',
  richText: 'Text',
  imageText: 'Image & text',
  cards: 'Cards',
  stats: 'Stats',
  cta: 'Call to action',
  faq: 'FAQ',
  gallery: 'Gallery',
  video: 'Video',
  html: 'Custom HTML',
};

const canvasLabel = (s: Section) =>
  String((s.type === 'html' ? s.label : s.heading) ?? '').trim() || TYPE_LABELS[s.type] || s.type;

/**
 * Sections for the live editor canvas. `head` holds the stylesheet tags with
 * absolute URLs (the editor's iframe has no base URL); scripts are left out.
 * `firstHeroId`: the hero rendered as the page's big h1 hero (default: the first
 * section, when it is a visible hero — the same rule renderPage uses).
 */
/**
 * The site's own stylesheets (and <html>/<body> classes) from the page shell, so
 * imported sections and the theme look the same in the editor as on the site.
 * URLs are made absolute against the site's origin; scripts are left out.
 */
export async function shellAssets(site: SiteKey, path: string): Promise<{ head: string; htmlClass: string; bodyClass: string }> {
  const html = await fetchOriginal(site, path).catch(() => null);
  if (!html) return { head: '', htmlClass: '', bodyClass: '' };
  const origin = config.siteOrigins[site];
  const headPart = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  const tags = [
    ...headPart.matchAll(/<link\b[^>]*>/gi),
    ...headPart.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),
  ]
    .map((m) => m[0])
    .filter((t) => !t.startsWith('<link') || /\srel=["']?stylesheet["'\s>]/i.test(t));
  const abs = (t: string) =>
    t
      .replace(/(href|src)="\/(?!\/)/g, `$1="${origin}/`)
      .replace(/url\((['"]?)\/(?!\/)/g, `url($1${origin}/`);
  const cls = (tag: string) => html.match(new RegExp(`<${tag}\\b[^>]*\\sclass="([^"]*)"`, 'i'))?.[1] ?? '';
  return { head: tags.map(abs).join('\n'), htmlClass: cls('html'), bodyClass: cls('body') };
}

export async function renderCanvas(
  sections: Section[],
  opts: { cmsOrigin: string; firstHeroId?: string | null; shell?: { site: SiteKey; path: string } },
): Promise<{ head: string; htmlClass: string; bodyClass: string; sections: CanvasSection[] }> {
  const visible = sections.filter((s) => !s.hidden);
  const firstHeroId = opts.firstHeroId !== undefined ? opts.firstHeroId : visible[0]?.type === 'hero' ? visible[0].id : null;
  const builder = sections
    .filter((s) => s.type !== 'html')
    .map((s) => ({
      ...s,
      ...(s.type === 'video' ? { embedUrl: videoEmbedUrl(String(s.url ?? '')) } : {}),
      isFirst: s.id === firstHeroId,
      editor: true,
    }) as Section);
  const { head, blocks } = await renderFragment(builder);
  const absHead = head
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/(href|src)="\/(?!\/)/g, `$1="${opts.cmsOrigin}/`);
  const shell = opts.shell ? await shellAssets(opts.shell.site, opts.shell.path) : { head: '', htmlClass: '', bodyClass: '' };
  return {
    // Site CSS first, so the builder's own section styles win where they overlap.
    head: [shell.head, absHead].filter(Boolean).join('\n'),
    htmlClass: shell.htmlClass,
    bodyClass: shell.bodyClass,
    sections: sections.map((s) => ({
      id: s.id,
      type: s.type,
      hidden: !!s.hidden,
      locked: s.type === 'html' && !!s.locked,
      label: canvasLabel(s),
      html: s.type === 'html' ? String(s.html ?? '') : (blocks.get(s.id) ?? ''),
    })),
  };
}

export const PREVIEW_BANNER = (label: string, editUrl: string) =>
  `<div role="status" style="position:sticky;top:0;z-index:2147483000;background:#fcd34d;color:#0f2747;font:600 14px/1.4 system-ui,sans-serif;padding:8px 16px;text-align:center">${label} — only signed-in admins can see this. <a href="${editUrl}" style="color:inherit;text-decoration:underline;margin-left:8px">Back to the editor</a></div>`;

export interface RenderOptions {
  preview: boolean;
  /** Absolute origin of this CMS, for asset URLs when the preview runs on another host. */
  cmsOrigin?: string;
}

/** Full HTML document for a page, or null when its site shell cannot be loaded. */
export async function renderPage(doc: PageDoc, opts: RenderOptions): Promise<string | null> {
  const page = serializePage(doc);
  const site = page.site as SiteKey;
  const sameDocument = !!page.source;
  const shellHtml = await fetchOriginal(site, sameDocument ? page.source!.path : '/');
  if (!shellHtml) return null;

  const visible = (page.sections as Section[]).filter((s) => !s.hidden);
  const builder = visible
    .filter((s) => s.type !== 'html')
    .map((s) => (s.type === 'video' ? { ...s, embedUrl: videoEmbedUrl(String(s.url ?? '')) } : s));
  // The first builder section may carry the page's h1 only if nothing imported comes before it.
  const firstIsBuilderHero = visible[0]?.type === 'hero';
  const { head, blocks } = await renderFragment(
    builder.map((s, i) => ({ ...s, isFirst: i === 0 && firstIsBuilderHero }) as Section),
  );

  const canonical = originUrl(site, page.path);
  const description = page.seoDescription;
  const title = page.seoTitle || page.title;

  let extraHead = head;
  if (opts.preview && opts.cmsOrigin) {
    // Previews run on the CMS host: point the shell's relative URLs at the real site,
    // and the CMS's own assets back at the CMS.
    extraHead = extraHead.replace(/(href|src)="\/(?!\/)/g, `$1="${opts.cmsOrigin}/`);
  }

  let html = compose({
    shellHtml,
    sameDocument,
    blocks: visible.map((s) =>
      s.type === 'html'
        ? s.locked
          ? { lockedSignature: String(s.signature ?? ''), fallback: String(s.html ?? '') }
          : { html: String(s.html ?? '') }
        : { html: blocks.get(s.id) ?? '' },
    ),
    title,
    description,
    canonical,
    ogImage: page.ogImage ? new URL(page.ogImage, `${config.siteOrigins.main}/`).toString() : '',
    noindex: page.noindex || opts.preview || page.status !== 'published',
    extraHead,
    previewBanner: opts.preview
      ? PREVIEW_BANNER(page.status === 'published' ? 'Preview' : 'Preview of a draft', `${opts.cmsOrigin ?? ''}/admin/pages/${page.id}`)
      : null,
  });
  // Site-wide SEO & GEO (settings, structured data, tracking) and this page's own fields.
  html = applySeo(html, {
    site,
    path: page.path,
    fields: { ...pickSeo(page as unknown as Record<string, unknown>), seoTitle: title },
    faqs: visible
      .filter((s) => s.type === 'faq')
      .flatMap((s) => ((s.items as Array<{ question: string; answer: string }>) ?? []).filter((q) => q.question && q.answer)),
    modifiedAt: (page as { updatedAt?: string | Date }).updatedAt ? new Date((page as { updatedAt: string | Date }).updatedAt) : null,
    preview: opts.preview || page.status !== 'published',
  });
  // Header / footer menus managed in the CMS (Navigation).
  html = applyNavigation(html, site, page.path);
  if (opts.preview) {
    html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${config.siteOrigins[site]}/">`);
  }
  return html;
}
