/**
 * Dynamic, server-side SEO for every HTML page the CMS serves on print-fast.com
 * and shop.print-fast.com: built-in site pages (passed through), CMS pages and
 * the blog. Settings and URL overrides live in MongoDB and apply within ~30s,
 * with no rebuild. Tracking tags are injected here too, gated on the site's
 * cookie consent (pf-cookie-consent-v1 / "pf-cookie-change").
 */
import type { HTMLElement } from 'node-html-parser';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import { SeoOverride } from '../models/SeoOverride.js';
import { Page, pagePath } from '../models/Page.js';
import { Post } from '../models/Post.js';
import { blogEnabled } from './preferences.js';
import { parseHtml } from './siteShell.js';
import { escapeHtml } from './text.js';
import { sitePages } from './sitePages.js';
import {
  normalizePath,
  pickSeo,
  seoSettingsSchema,
  SEO_DEFAULTS,
  trackingSchema,
  TRACKING_DEFAULTS,
  ORG_TYPES,
  type SeoFields,
  type SeoSettings,
  type TrackingSettings,
} from './seoSchema.js';
import type { SiteKey } from './pageSchema.js';

// ---------------------------------------------------------------------------
// Settings + overrides, held in memory (every page request needs them)
// ---------------------------------------------------------------------------
let state: { at: number; seo: SeoSettings; tracking: TrackingSettings; overrides: Map<string, Partial<SeoFields>> } | null = null;
const STATE_TTL_MS = 30_000;
const listeners: Array<() => void> = [];

/** Called after any save, so cached rendered pages are dropped. */
export const onSeoChange = (fn: () => void) => listeners.push(fn);

const merge = <T>(schema: { cast: (v: unknown) => unknown }, defaults: T, stored: unknown): T => {
  try {
    return schema.cast(deepMerge(defaults as Record<string, unknown>, (stored ?? {}) as Record<string, unknown>)) as T;
  } catch {
    return defaults;
  }
};

function deepMerge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) {
    const av = a?.[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && av && typeof av === 'object' && !Array.isArray(av)
      ? deepMerge(av as Record<string, unknown>, v as Record<string, unknown>)
      : v;
  }
  return out;
}

export async function loadSeoState(force = false) {
  if (!force && state && Date.now() - state.at < STATE_TTL_MS) return state;
  const doc = await getSettingsDoc();
  const rows = await SeoOverride.find().lean();
  state = {
    at: Date.now(),
    seo: merge(seoSettingsSchema, SEO_DEFAULTS, doc.seo),
    tracking: merge(trackingSchema, TRACKING_DEFAULTS, doc.tracking),
    overrides: new Map(rows.map((r) => [`${r.site}:${r.path}`, pickSeo(r as unknown as Record<string, unknown>)])),
  };
  return state;
}

export async function invalidateSeo() {
  await loadSeoState(true);
  for (const fn of listeners) fn();
}

/** Synchronous view for hot paths; null until the first load. */
export const seoStateNow = () => state;

export function startSeoState() {
  const tick = () => loadSeoState(true).catch((err) => console.warn('[cms] seo settings refresh failed:', err?.message ?? err));
  void tick();
  setInterval(tick, STATE_TTL_MS).unref();
}

export const overrideFor = (site: SiteKey, path: string) => state?.overrides.get(`${site}:${normalizePath(path)}`) ?? null;

// ---------------------------------------------------------------------------
// Head editing helpers
// ---------------------------------------------------------------------------
function setMeta(head: HTMLElement, attr: 'name' | 'property', key: string, value: string | undefined, onlyIfMissing = false) {
  if (!value) return;
  const els = head.querySelectorAll(`meta[${attr}="${key}"]`);
  if (els.length) {
    if (onlyIfMissing) return;
    els.forEach((el, i) => (i === 0 ? el.setAttribute('content', value) : el.remove()));
  } else head.insertAdjacentHTML('beforeend', `<meta ${attr}="${key}" content="${escapeHtml(value)}">`);
}
const getMeta = (head: HTMLElement, attr: 'name' | 'property', key: string) =>
  head.querySelector(`meta[${attr}="${key}"]`)?.getAttribute('content') ?? '';

const absolute = (url: string, origin: string) => {
  if (!url) return '';
  try {
    return new URL(url, origin).href;
  } catch {
    return '';
  }
};

const BOT_NAMES = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'meta-externalagent', 'Amazonbot', 'DuckAssistBot',
];

// ---------------------------------------------------------------------------
// Structured data
// ---------------------------------------------------------------------------
function organizationLd(seo: SeoSettings) {
  const o = seo.organization;
  if (!o.name) return null;
  const orgUrl = o.url || config.publicUrl;
  const addr = o.address;
  const hasAddress = !!(addr.street || addr.city);
  return {
    '@context': 'https://schema.org',
    '@type': ORG_TYPES.includes(o.type as (typeof ORG_TYPES)[number]) ? o.type : 'Organization',
    '@id': `${orgUrl.replace(/\/+$/, '')}#organization`,
    name: o.name,
    ...(o.legalName ? { legalName: o.legalName } : {}),
    url: orgUrl,
    ...(o.logo ? { logo: o.logo, image: o.logo } : {}),
    ...(o.description || seo.defaultDescription ? { description: o.description || seo.defaultDescription } : {}),
    ...(o.phone ? { telephone: o.phone } : {}),
    ...(o.email ? { email: o.email } : {}),
    ...(o.foundingDate ? { foundingDate: o.foundingDate } : {}),
    ...(o.priceRange && o.type !== 'Organization' ? { priceRange: o.priceRange } : {}),
    ...(o.sameAs.length ? { sameAs: o.sameAs } : {}),
    ...(o.areaServed.length ? { areaServed: o.areaServed } : {}),
    ...(o.openingHours.length && o.type !== 'Organization' ? { openingHours: o.openingHours } : {}),
    ...(hasAddress
      ? {
          address: {
            '@type': 'PostalAddress',
            ...(addr.street ? { streetAddress: addr.street } : {}),
            ...(addr.city ? { addressLocality: addr.city } : {}),
            ...(addr.region ? { addressRegion: addr.region } : {}),
            ...(addr.postalCode ? { postalCode: addr.postalCode } : {}),
            ...(addr.country ? { addressCountry: addr.country } : {}),
          },
        }
      : {}),
    ...(o.geo.lat != null && o.geo.lng != null ? { geo: { '@type': 'GeoCoordinates', latitude: o.geo.lat, longitude: o.geo.lng } } : {}),
    ...(o.phone || o.email
      ? { contactPoint: { '@type': 'ContactPoint', ...(o.phone ? { telephone: o.phone } : {}), ...(o.email ? { email: o.email } : {}), contactType: 'sales', availableLanguage: ['English'] } }
      : {}),
  };
}

const typesOf = (node: Record<string, unknown>) => ([] as unknown[]).concat(node['@type'] ?? []).map(String);

const prettySegment = (s: string) => decodeURIComponent(s).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// ---------------------------------------------------------------------------
// The pass
// ---------------------------------------------------------------------------
export interface SeoContext {
  site: SiteKey;
  /** Request path, e.g. "/about-us/". */
  path: string;
  /** Page-level fields (CMS page / post / URL override). Empty values keep what the page has. */
  fields?: Partial<SeoFields> | null;
  /** Use the title template with fields.seoTitle (false when seoTitle is already a full title). */
  templateTitle?: boolean;
  faqs?: Array<{ question: string; answer: string }>;
  modifiedAt?: Date | null;
  /** Admin previews: keep everything, add noindex. */
  preview?: boolean;
}

export function applySeo(html: string, ctx: SeoContext): string {
  const st = state;
  if (!st) return html;
  const { seo, tracking } = st;
  const origin = config.siteOrigins[ctx.site] ?? config.publicUrl;
  const root = parseHtml(html);
  const head = root.querySelector('head');
  if (!head) return html;
  const path = normalizePath(ctx.path);
  const f = { ...(overrideFor(ctx.site, path) ?? {}), ...stripEmpty(ctx.fields ?? {}) } as Partial<SeoFields>;

  // --- title / description / keywords -------------------------------------------
  if (f.seoTitle) {
    const full = ctx.templateTitle !== false && seo.titleTemplate && !f.seoTitle.includes(seo.siteName)
      ? seo.titleTemplate.replace('%s', f.seoTitle)
      : f.seoTitle;
    const t = head.querySelector('title');
    if (t) t.set_content(escapeHtml(full));
    else head.insertAdjacentHTML('afterbegin', `<title>${escapeHtml(full)}</title>`);
  }
  const title = head.querySelector('title')?.text.trim() ?? '';
  if (f.seoDescription) setMeta(head, 'name', 'description', f.seoDescription);
  else setMeta(head, 'name', 'description', seo.defaultDescription, true);
  const description = getMeta(head, 'name', 'description');
  if (f.seoKeywords) setMeta(head, 'name', 'keywords', f.seoKeywords);

  // --- canonical / robots -----------------------------------------------------------
  const canonicalUrl = f.canonical ? absolute(f.canonical, origin) : '';
  if (canonicalUrl) {
    const c = head.querySelector('link[rel="canonical"]');
    if (c) c.setAttribute('href', canonicalUrl);
    else head.insertAdjacentHTML('beforeend', `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">`);
  }
  const canonical = head.querySelector('link[rel="canonical"]')?.getAttribute('href') || `${origin}${path}`;
  if (f.noindex || f.nofollow || ctx.preview) {
    const robots = ctx.preview ? 'noindex, nofollow' : `${f.noindex ? 'noindex' : 'index'}, ${f.nofollow ? 'nofollow' : 'follow'}`;
    head.querySelectorAll('meta[name="robots"], meta[name="googlebot"]').forEach((m) => m.remove());
    head.insertAdjacentHTML('beforeend', `<meta name="robots" content="${robots}">`);
  }

  // --- Open Graph / Twitter ------------------------------------------------------------
  const ogTitle = f.ogTitle || (f.seoTitle ? title : '');
  const ogDesc = f.ogDescription || f.seoDescription || '';
  const ogImage = absolute(f.ogImage || '', origin);
  if (ogTitle) {
    setMeta(head, 'property', 'og:title', ogTitle);
    setMeta(head, 'name', 'twitter:title', ogTitle);
    setMeta(head, 'property', 'og:image:alt', ogTitle);
    setMeta(head, 'name', 'twitter:image:alt', ogTitle);
  }
  if (ogDesc) {
    setMeta(head, 'property', 'og:description', ogDesc);
    setMeta(head, 'name', 'twitter:description', ogDesc);
  }
  if (ogImage) {
    setMeta(head, 'property', 'og:image', ogImage);
    setMeta(head, 'name', 'twitter:image', ogImage);
  } else if (seo.defaultOgImage) {
    const def = absolute(seo.defaultOgImage, origin);
    setMeta(head, 'property', 'og:image', def, true);
    setMeta(head, 'name', 'twitter:image', def, true);
  }
  if (canonicalUrl) setMeta(head, 'property', 'og:url', canonicalUrl);
  setMeta(head, 'property', 'og:site_name', seo.siteName);
  setMeta(head, 'property', 'og:locale', seo.locale, true);
  setMeta(head, 'name', 'twitter:card', 'summary_large_image', true);
  setMeta(head, 'name', 'twitter:site', seo.twitterHandle);

  // --- verification + local (geo) meta ---------------------------------------------------
  const v = seo.verification;
  setMeta(head, 'name', 'google-site-verification', v.google);
  setMeta(head, 'name', 'msvalidate.01', v.bing);
  setMeta(head, 'name', 'yandex-verification', v.yandex);
  setMeta(head, 'name', 'p:domain_verify', v.pinterest);
  setMeta(head, 'name', 'facebook-domain-verification', v.facebook);
  const geo = seo.organization.geo;
  if (seo.geoMeta.enabled) {
    setMeta(head, 'name', 'geo.region', seo.geoMeta.region);
    setMeta(head, 'name', 'geo.placename', seo.geoMeta.placename);
    if (geo.lat != null && geo.lng != null) {
      setMeta(head, 'name', 'geo.position', `${geo.lat};${geo.lng}`);
      setMeta(head, 'name', 'ICBM', `${geo.lat}, ${geo.lng}`);
    }
  }

  // --- structured data ---------------------------------------------------------------
  const scripts = head.querySelectorAll('script[type="application/ld+json"]').concat(
    root.querySelectorAll('body script[type="application/ld+json"]'),
  );
  const nodes: Array<{ el: HTMLElement; data: Record<string, unknown> }> = [];
  for (const el of scripts) {
    try {
      const data = JSON.parse(el.text);
      if (data && typeof data === 'object' && !Array.isArray(data)) nodes.push({ el, data });
    } catch {
      /* leave it alone */
    }
  }
  const has = (type: string) => nodes.some((n) => typesOf(n.data).includes(type));
  const add = (data: unknown) => head.insertAdjacentHTML('beforeend', `<script type="application/ld+json">${ldJson(data)}</script>`);

  const org = organizationLd(seo);
  if (org) {
    for (const n of nodes) {
      const isOrg = typesOf(n.data).some((t) => (ORG_TYPES as readonly string[]).includes(t)) || String(n.data['@id'] ?? '').endsWith('#organization');
      if (isOrg) n.el.remove();
    }
    add(org);
  }
  for (const n of nodes) {
    const types = typesOf(n.data);
    if (types.includes('WebSite') && ctx.site === 'main' && blogEnabled() && !n.data.potentialAction) {
      n.data.potentialAction = {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: `${config.publicUrl}/blog/search/?q={search_term_string}` },
        'query-input': 'required name=search_term_string',
      };
      n.el.set_content(ldJson(n.data));
    }
    if (types.includes('WebPage') && (f.seoTitle || f.seoDescription || ctx.modifiedAt)) {
      if (f.seoTitle) n.data.name = title;
      if (f.seoDescription) n.data.description = description;
      if (ctx.modifiedAt) n.data.dateModified = ctx.modifiedAt.toISOString();
      n.el.set_content(ldJson(n.data));
    }
  }
  if (!has('WebPage') && !has('BlogPosting') && !has('Article')) {
    add({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonical}#webpage`,
      url: canonical,
      name: title,
      ...(description ? { description } : {}),
      inLanguage: seo.locale.replace('_', '-'),
      ...(ctx.modifiedAt ? { dateModified: ctx.modifiedAt.toISOString() } : {}),
      ...(org ? { publisher: { '@id': org['@id'] } } : {}),
    });
  }
  if (!has('BreadcrumbList') && path !== '/') {
    const parts = path.split('/').filter(Boolean);
    add({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [{ name: 'Home', href: '/' }, ...parts.map((p, i) => ({ name: prettySegment(p), href: `/${parts.slice(0, i + 1).join('/')}/` }))].map((b, i, all) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: i === all.length - 1 && title ? title.split(/\s[·|–—-]\s/)[0] : b.name,
        item: `${origin}${b.href}`,
      })),
    });
  }
  if (ctx.faqs?.length && !has('FAQPage')) {
    add({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: ctx.faqs.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
    });
  }
  if (f.schemaJson?.trim()) {
    try {
      const custom = JSON.parse(f.schemaJson);
      for (const item of Array.isArray(custom) ? custom : [custom]) add(item);
    } catch {
      /* validated on save */
    }
  }

  // --- tracking ------------------------------------------------------------------------
  if (!ctx.preview) injectTracking(root, head, tracking, html.includes('oaiq.min.js'));

  const out = root.toString();
  return /^\s*<!doctype/i.test(out) ? out : `<!DOCTYPE html>\n${out}`;
}

const stripEmpty = (f: Partial<SeoFields>) =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== false && v != null)) as Partial<SeoFields>;

/** JSON for a <script> body: "</" can't end the element early. */
const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

// ---------------------------------------------------------------------------
// Tracking: one small loader, consent-gated per category.
// ---------------------------------------------------------------------------
const LOADER = `(function(){var c=JSON.parse(document.getElementById('pf-tags').textContent),K='pf-cookie-consent-v1',s={};
function cats(){try{return(JSON.parse(localStorage.getItem(K))||{}).categories||{}}catch(e){return{}}}
function load(u){var e=document.createElement('script');e.async=true;e.src=u;document.head.appendChild(e)}
function g(){window.dataLayer.push(arguments)}
function run(p){var a=p.analytics===true,m=p.marketing===true;
if(c.ga4||c.gtm||c.ads){window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||g;
if(!s.cm){window.gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',wait_for_update:500});s.cm=1}
window.gtag('consent','update',{analytics_storage:a?'granted':'denied',ad_storage:m?'granted':'denied',ad_user_data:m?'granted':'denied',ad_personalization:m?'granted':'denied'});
if(c.ga4){window['ga-disable-'+c.ga4]=!a}}
if(c.ga4&&a&&!s.ga){s.ga=1;if(!s.js){window.gtag('js',new Date());s.js=1}window.gtag('config',c.ga4);load('https://www.googletagmanager.com/gtag/js?id='+c.ga4)}
if(c.ads&&m&&!s.ads){s.ads=1;if(!s.js){window.gtag('js',new Date());s.js=1}window.gtag('config',c.ads);if(!s.ga)load('https://www.googletagmanager.com/gtag/js?id='+c.ads)}
if(c.gtm&&(a||m)&&!s.gtm){s.gtm=1;window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});load('https://www.googletagmanager.com/gtm.js?id='+c.gtm)}
if(c.meta){if(m&&!s.meta){s.meta=1;if(!window.fbq){var n=window.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!window._fbq)window._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];load('https://connect.facebook.net/en_US/fbevents.js')}window.fbq('consent','grant');window.fbq('init',c.meta);window.fbq('track','PageView')}else if(s.meta)window.fbq('consent',m?'grant':'revoke')}
if(c.oai){if(m&&!s.oai&&!window.oaiq){s.oai=1;var q=function(){q.q.push(arguments)};q.q=[];window.oaiq=q;load('https://bzrcdn.openai.com/sdk/oaiq.min.js');window.oaiq('consent',true);window.oaiq('init',{pixelId:c.oai});window.oaiq('measure','page_viewed',{type:'contents'})}else if(s.oai)window.oaiq('consent',m)}
if(c.li&&m&&!s.li){s.li=1;window._linkedin_partner_id=c.li;window._linkedin_data_partner_ids=[c.li];load('https://snap.licdn.com/li.lms-analytics/insight.min.js')}
document.querySelectorAll('template[data-pf-snippet]').forEach(function(t){var k=t.getAttribute('data-category');if(t.getAttribute('data-done')||!(k==='necessary'||(k==='analytics'&&a)||(k==='marketing'&&m)))return;t.setAttribute('data-done','1');var to=t.getAttribute('data-placement')==='head'?document.head:document.body;Array.prototype.forEach.call(t.content.childNodes,function(n){if(n.nodeName==='SCRIPT'){var e=document.createElement('script');for(var i=0;i<n.attributes.length;i++)e.setAttribute(n.attributes[i].name,n.attributes[i].value);e.text=n.textContent;to.appendChild(e)}else to.appendChild(n.cloneNode(true))})})}
if(c.gac||c.oac){window.__pfCampaignIds={ga4:c.gac||'',oai:c.oac||''};window.dispatchEvent(new Event('pf-campaign-ids'))}
run(cats());window.addEventListener('pf-cookie-change',function(e){run(e.detail||cats())});window.addEventListener('storage',function(e){if(e.key===K)run(cats())});
window.addEventListener('pf-campaign-lead',function(){var p=cats();if(p.analytics&&s.ga)window.gtag('event','generate_lead');if(p.marketing&&s.meta)window.fbq('track','Lead');if(p.marketing&&s.oai)window.oaiq('measure','lead_created',{type:'customer_action'})})})();`;

function trackingConfig(t: TrackingSettings, pageHasCampaignTags: boolean) {
  const cfg: Record<string, string> = {};
  // Landing pages load GA4 and the OpenAI pixel themselves (CampaignMeasurement.astro, which adds the
  // campaign parameters). Both IDs still come from Settings → Tracking & pixels: on those pages they are
  // handed over as `gac` / `oac` (window.__pfCampaignIds + a 'pf-campaign-ids' event) instead of `ga4` / `oai`.
  if (t.ga4Id) cfg[pageHasCampaignTags ? 'gac' : 'ga4'] = t.ga4Id;
  if (t.openaiPixelId) cfg[pageHasCampaignTags ? 'oac' : 'oai'] = t.openaiPixelId;
  if (t.gtmId) cfg.gtm = t.gtmId;
  if (t.googleAdsId) cfg.ads = t.googleAdsId;
  if (t.metaPixelId) cfg.meta = t.metaPixelId;
  if (t.linkedinPartnerId) cfg.li = t.linkedinPartnerId;
  return { cfg, snippets: t.snippets.filter((s) => s.enabled && s.html.trim()) };
}

/** True when Settings → Tracking & pixels has anything to inject, so pages must pass through the CMS to get it. */
export function trackingConfigured(): boolean {
  if (!state) return false;
  const { cfg, snippets } = trackingConfig(state.tracking, false);
  return Object.keys(cfg).length > 0 || snippets.length > 0;
}

/**
 * Tracking alone (no other SEO changes): for pages served while Settings → SEO & GEO is off, and for
 * landing pages (/lp/…). Tracking is its own setting and applies to every page either way.
 */
export function applyTracking(html: string): string {
  const st = state;
  if (!st || html.includes('id="pf-tags"')) return html;
  const root = parseHtml(html);
  const head = root.querySelector('head');
  if (!head) return html;
  injectTracking(root, head, st.tracking, html.includes('oaiq.min.js'));
  const out = root.toString();
  return /^\s*<!doctype/i.test(out) ? out : `<!DOCTYPE html>\n${out}`;
}

/**
 * The same tags and snippets as one script, loaded by the shared site Header and Footer
 * (packages/common/src/components/TrackingTags.astro), so every page of every site gets them,
 * including pages Nginx serves straight from the static site. It does nothing on a page
 * the CMS already injected tracking into (#pf-tags), and runs once per page.
 */
export function trackingScript(): string {
  const st = state;
  if (!st) return '/* tracking not loaded yet */';
  const camp = trackingConfig(st.tracking, true);
  const all = trackingConfig(st.tracking, false);
  if (!Object.keys(all.cfg).length && !all.snippets.length) return '/* no tracking configured */';
  const data = {
    cfg: all.cfg,
    campCfg: camp.cfg,
    snippets: all.snippets.map((s) => ({ name: s.name, category: s.category, placement: s.placement, html: s.html })),
  };
  return `(function(){if(window.__pfTracking||document.getElementById('pf-tags'))return;window.__pfTracking=1;
var d=${ldJson(data)};
var camp=!!(window.__pfCampaignTags||document.querySelector('script[src*="oaiq.min.js"]'));
var j=document.createElement('script');j.id='pf-tags';j.type='application/json';j.textContent=JSON.stringify(camp?d.campCfg:d.cfg);document.head.appendChild(j);
d.snippets.forEach(function(s){var t=document.createElement('template');t.setAttribute('data-pf-snippet','');t.setAttribute('data-category',s.category);t.setAttribute('data-placement',s.placement);t.setAttribute('data-name',s.name);t.innerHTML=s.html;(s.placement==='head'?document.head:document.body).appendChild(t)});
${LOADER}})();`;
}

function injectTracking(root: HTMLElement, head: HTMLElement, t: TrackingSettings, pageHasCampaignTags: boolean) {
  const { cfg, snippets } = trackingConfig(t, pageHasCampaignTags);
  if (!Object.keys(cfg).length && !snippets.length) return;
  head.insertAdjacentHTML(
    'beforeend',
    `<script id="pf-tags" type="application/json">${ldJson(cfg)}</script>` +
      snippets
        .filter((s) => s.placement === 'head')
        .map((s) => snippetTemplate(s))
        .join('') +
      `<script>${LOADER}</script>`,
  );
  const bodyEnd = snippets.filter((s) => s.placement !== 'head');
  if (bodyEnd.length) root.querySelector('body')?.insertAdjacentHTML('beforeend', bodyEnd.map((s) => snippetTemplate(s)).join(''));
}

const snippetTemplate = (s: TrackingSettings['snippets'][number]) =>
  `<template data-pf-snippet data-category="${s.category}" data-placement="${s.placement}" data-name="${escapeHtml(s.name)}">${s.html.replace(/<\/template/gi, '<\\/template')}</template>`;

// ---------------------------------------------------------------------------
// robots.txt, llms.txt, pages sitemap
// ---------------------------------------------------------------------------
export function robotsTxt(site: SiteKey) {
  const seo = state?.seo ?? SEO_DEFAULTS;
  const origin = config.siteOrigins[site];
  const rules = ['Allow: /', ...seo.robots.disallow.map((p) => `Disallow: ${p}`), ...seo.robots.extra.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)];
  const lines = [`# ${seo.siteName} — ${origin}`, '# Generated by the PrintFast CMS (Settings → SEO & GEO).', '', 'User-agent: *', ...rules, ''];
  lines.push(seo.robots.allowAiCrawlers ? '# AI search and assistants — allowed to read and cite this site' : '# AI crawlers — not allowed');
  for (const bot of BOT_NAMES) lines.push(`User-agent: ${bot}`);
  lines.push(...(seo.robots.allowAiCrawlers ? rules : ['Disallow: /']), '');
  lines.push(`Sitemap: ${origin}/sitemap-index.xml`, `Sitemap: ${origin}/pages-sitemap.xml`);
  if (site === 'main' && blogEnabled()) lines.push(`Sitemap: ${origin}/blog/sitemap.xml`);
  if (seo.llms.enabled) lines.push('', `# Summary for AI assistants: ${origin}/llms.txt`);
  return lines.join('\n') + '\n';
}

export async function llmsTxt(site: SiteKey) {
  const { seo } = await loadSeoState();
  const origin = config.siteOrigins[site];
  const o = seo.organization;
  const out: string[] = [`# ${seo.siteName}${site === 'shop' ? ' — Shop' : ''}`, ''];
  const summary = seo.llms.summary || seo.defaultDescription;
  if (summary) out.push(`> ${summary.replace(/\s+/g, ' ')}`, '');
  if (seo.llms.extra.trim()) out.push(seo.llms.extra.trim(), '');

  const contact = [
    o.phone && `- Phone: ${o.phone}`,
    o.email && `- Email: ${o.email}`,
    (o.address.street || o.address.city) && `- Address: ${[o.address.street, o.address.city, o.address.region, o.address.postalCode, o.address.country].filter(Boolean).join(', ')}`,
    o.openingHours.length && `- Hours: ${o.openingHours.join('; ')}`,
    o.areaServed.length && `- Service area: ${o.areaServed.join(', ')}`,
    o.sameAs.length && `- Profiles: ${o.sameAs.join(', ')}`,
  ].filter(Boolean);
  if (contact.length) out.push('## Contact', '', ...(contact as string[]), '');

  // Pages: the site's sitemap, plus pages built in the CMS.
  const { pages } = await sitePages();
  const cms = await Page.find({ site, status: 'published', noindex: { $ne: true } }).select('title seoTitle seoDescription slug').lean();
  const byPath = new Map<string, { title: string; desc: string }>();
  for (const p of pages.filter((p) => p.site === site)) {
    const ov = overrideFor(site, p.path);
    if (ov?.noindex) continue;
    byPath.set(p.path, { title: ov?.seoTitle || p.title, desc: ov?.seoDescription || '' });
  }
  for (const p of cms) byPath.set(pagePath(p.slug ?? ''), { title: p.seoTitle || p.title, desc: p.seoDescription || '' });
  if (byPath.size) {
    out.push('## Pages', '');
    for (const [path, p] of [...byPath].sort(([a], [b]) => a.localeCompare(b)).slice(0, 300)) {
      out.push(`- [${p.title}](${origin}${path})${p.desc ? `: ${p.desc}` : ''}`);
    }
    out.push('');
  }

  if (site === 'main' && blogEnabled()) {
    const posts = await Post.find({ status: 'published', publishedAt: { $lte: new Date() }, noindex: { $ne: true } })
      .select('title slug excerpt seoDescription')
      .sort({ publishedAt: -1 })
      .limit(100)
      .lean();
    if (posts.length) {
      out.push('## Blog', '');
      for (const p of posts) out.push(`- [${p.title}](${origin}/blog/${p.slug}/)${p.seoDescription || p.excerpt ? `: ${(p.seoDescription || p.excerpt || '').replace(/\s+/g, ' ')}` : ''}`);
      out.push('');
    }
  }
  out.push('## Optional', '', `- [Sitemap](${origin}/sitemap-index.xml)`, ...(site === 'main' && blogEnabled() ? [`- [Blog sitemap](${origin}/blog/sitemap.xml)`] : []), '');
  return out.join('\n');
}

export async function pagesSitemap(site: SiteKey) {
  const origin = config.siteOrigins[site];
  const rows = await Page.find({ site, status: 'published', source: null, noindex: { $ne: true } }).select('slug updatedAt').lean();
  const urls = rows
    .map((r) => `<url><loc>${escapeHtml(`${origin}${pagePath(r.slug ?? '')}`)}</loc>${r.updatedAt ? `<lastmod>${new Date(r.updatedAt).toISOString()}</lastmod>` : ''}</url>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
}
