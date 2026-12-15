import { Page } from '../models/Page.js';
import type { SiteKey } from './pageSchema.js';

// Every page request on print-fast.com / shop.print-fast.com reaches the CMS
// first, so "is there a published CMS page here?" must not cost a DB query.
// Saves in this process refresh it at once; the timer covers anything else.
const published = new Map<SiteKey, Set<string>>([
  ['main', new Set()],
  ['shop', new Set()],
]);
const rendered = new Map<string, { at: number; html: string }>();

export async function refreshPageIndex() {
  const rows = await Page.find({ status: 'published' }).select('site slug').lean();
  const next = new Map<SiteKey, Set<string>>([
    ['main', new Set()],
    ['shop', new Set()],
  ]);
  for (const r of rows) next.get((r.site as SiteKey) ?? 'main')?.add(r.slug ?? '');
  for (const [k, v] of next) published.set(k, v);
  rendered.clear();
}

export const isPublished = (site: SiteKey, slug: string) => published.get(site)?.has(slug) ?? false;

export function startPageIndex() {
  const tick = () => refreshPageIndex().catch((err) => console.warn('[cms] page index refresh failed:', err?.message ?? err));
  void tick();
  setInterval(tick, 30_000).unref();
}

/** Composed HTML of published pages, kept briefly (the shell itself is cached for 5 min). */
const RENDER_TTL_MS = 60_000;
export const getRendered = (key: string) => {
  const hit = rendered.get(key);
  return hit && Date.now() - hit.at < RENDER_TTL_MS ? hit.html : null;
};
export const setRendered = (key: string, html: string) => rendered.set(key, { at: Date.now(), html });
