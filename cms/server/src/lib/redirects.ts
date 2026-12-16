/**
 * Redirects (Settings → Redirects). Applied by the CMS to GET/HEAD page requests
 * on print-fast.com and shop.print-fast.com before any page is served
 * (index.ts → redirectMiddleware). Rules are held in memory; hit counts are
 * batched and written at most once a minute.
 *
 * Only URLs that reach the CMS can redirect: page-like paths and /blog/…
 * Addresses with a file extension (except .xml / .txt) go straight to the
 * static site in Nginx.
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import type { SiteKey } from './pageSchema.js';

export const REDIRECT_TYPES = [301, 302, 307, 308] as const;
export const REDIRECT_SITES = ['main', 'shop', 'all'] as const;
export type RedirectSite = (typeof REDIRECT_SITES)[number];

export interface Redirect {
  id: string;
  from: string;
  to: string;
  type: (typeof REDIRECT_TYPES)[number];
  site: RedirectSite;
  enabled: boolean;
  hits: number;
  lastHitAt: string | null;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export const MAX_REDIRECTS = 2000;
export const newRedirectId = () => crypto.randomBytes(6).toString('hex');

/** "/Old-Page" → "/old-page"; "/old/" → "/old"; "" → "/". Query and hash dropped. Keeps a trailing "*". */
export function normalizeFrom(p: string) {
  let s = String(p ?? '').trim();
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).pathname + (s.endsWith('*') ? '*' : '');
  } catch {
    /* validated elsewhere */
  }
  const wildcard = s.endsWith('*');
  s = s.replace(/\*+$/, '').split(/[?#]/)[0].replace(/\/{2,}/g, '/');
  if (!s.startsWith('/')) s = `/${s}`;
  s = s.toLowerCase();
  if (!wildcard) s = s.replace(/\/+$/, '') || '/';
  return wildcard ? `${s}*` : s;
}

const FROM_RX = /^\/[^\s?#]*\*?$/;
const TO_RX = /^(\/(?!\/)|https?:\/\/)[^\s]*$/i;

export const redirectSchema = yup.object({
  from: yup
    .string()
    .trim()
    .required('Enter the old address, like /old-page/')
    .max(500)
    .transform((v: string) => (v ? normalizeFrom(v) : v))
    .test('from', 'Use a path on the site, like /old-page/ (a trailing * matches everything under it)', (v) => !!v && FROM_RX.test(v) && !v.slice(0, -1).includes('*'))
    .test('reserved', 'The admin, API and media addresses cannot be redirected', (v) => !v || !/^\/(admin|api|media)(\/|\*|$)/.test(v)),
  to: yup
    .string()
    .trim()
    .required('Enter where it should go')
    .max(1000)
    .test('to', 'Use a path like /new-page/ or a full https:// link', (v) => !!v && TO_RX.test(v)),
  type: yup.number().oneOf([...REDIRECT_TYPES], 'Pick 301, 302, 307 or 308').default(301),
  site: yup.string().oneOf([...REDIRECT_SITES], 'Pick a website').default('all'),
  enabled: yup.boolean().default(true),
  note: yup.string().trim().max(300).default(''),
});
export type RedirectInput = yup.InferType<typeof redirectSchema>;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let rules: Redirect[] = [];
let exact = new Map<string, Redirect>();
let wild: Redirect[] = [];

function index(list: Redirect[]) {
  rules = list;
  const e = new Map<string, Redirect>();
  const w: Redirect[] = [];
  for (const r of list) {
    if (!r.enabled) continue;
    if (r.from.endsWith('*')) w.push(r);
    else for (const site of r.site === 'all' ? (['main', 'shop'] as const) : [r.site]) {
      const key = `${site}:${r.from}`;
      // A site-specific rule beats an "all sites" rule for the same address.
      if (!e.has(key) || r.site !== 'all') e.set(key, r);
    }
  }
  w.sort((a, b) => b.from.length - a.from.length);
  exact = e;
  wild = w;
}

const toRedirect = (raw: Record<string, unknown>): Redirect | null => {
  if (!raw || typeof raw.from !== 'string' || typeof raw.to !== 'string') return null;
  const type = REDIRECT_TYPES.includes(Number(raw.type) as Redirect['type']) ? (Number(raw.type) as Redirect['type']) : 301;
  return {
    id: String(raw.id || newRedirectId()),
    from: normalizeFrom(raw.from),
    to: raw.to,
    type,
    site: REDIRECT_SITES.includes(raw.site as RedirectSite) ? (raw.site as RedirectSite) : 'all',
    enabled: raw.enabled !== false,
    hits: Number(raw.hits) || 0,
    lastHitAt: raw.lastHitAt ? String(raw.lastHitAt) : null,
    note: String(raw.note ?? ''),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? raw.createdAt ?? new Date().toISOString()),
  };
};

const readStored = (stored: unknown): Redirect[] =>
  (Array.isArray((stored as { items?: unknown })?.items) ? ((stored as { items: unknown[] }).items as Record<string, unknown>[]) : [])
    .map(toRedirect)
    .filter((r): r is Redirect => !!r);

export async function loadRedirects() {
  const doc = await getSettingsDoc();
  index(readStored(doc.redirects));
  return rules;
}

export const redirectsNow = () => rules;

/** Replace the whole list (with any pending hits folded in). */
export async function saveRedirects(list: Redirect[]) {
  await flushHits();
  const doc = await getSettingsDoc();
  doc.set('redirects', { items: list });
  doc.markModified('redirects');
  await doc.save();
  index(list);
  return rules;
}

// --- hits, batched --------------------------------------------------------------
const pending = new Map<string, { n: number; at: string }>();
async function flushHits() {
  if (!pending.size) return;
  const batch = new Map(pending);
  pending.clear();
  try {
    const doc = await getSettingsDoc();
    const list = readStored(doc.redirects);
    for (const r of list) {
      const p = batch.get(r.id);
      if (p) {
        r.hits += p.n;
        r.lastHitAt = p.at;
      }
    }
    doc.set('redirects', { items: list });
    doc.markModified('redirects');
    await doc.save();
    // Keep the in-memory list (and its enabled flags) in step.
    for (const r of rules) {
      const p = batch.get(r.id);
      if (p) {
        r.hits += p.n;
        r.lastHitAt = p.at;
      }
    }
  } catch (err) {
    console.warn('[cms] redirect hit flush failed:', err instanceof Error ? err.message : err);
  }
}

export function startRedirects() {
  const tick = () => loadRedirects().catch((err) => console.warn('[cms] redirects refresh failed:', err?.message ?? err));
  void tick();
  setInterval(() => void flushHits(), 60_000).unref();
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------
export function findRedirect(site: SiteKey, rawPath: string): { rule: Redirect; target: string } | null {
  if (!rules.length) return null;
  let p: string;
  try {
    p = decodeURIComponent(rawPath);
  } catch {
    p = rawPath;
  }
  const key = p.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  const hit = exact.get(`${site}:${key}`);
  if (hit) return { rule: hit, target: hit.to };
  for (const r of wild) {
    if (r.site !== 'all' && r.site !== site) continue;
    // "/old/*" matches /old, /old/ and everything under /old/; "/old*" also matches /older.
    const prefix = r.from.slice(0, -1);
    if (key === prefix || `${key}/`.startsWith(prefix) || key.startsWith(prefix)) {
      const rest = p.length > prefix.length ? p.slice(prefix.length).replace(/^\/+/, '') : '';
      const target = r.to.includes('*') ? r.to.replace('*', rest) : r.to;
      return { rule: r, target };
    }
  }
  return null;
}

/** Follow a target through the rules, for the "test a URL" box and chain/loop checks. */
export function traceRedirects(site: SiteKey, path: string, list: Redirect[] = rules, maxHops = 10) {
  const saved = { rules, exact, wild };
  index(list);
  try {
    const hops: Array<{ from: string; to: string; type: number; ruleId: string }> = [];
    const seen = new Set<string>();
    let cur = path;
    let loop = false;
    for (let i = 0; i < maxHops; i++) {
      const m = findRedirect(site, cur);
      if (!m) break;
      hops.push({ from: cur, to: m.target, type: m.rule.type, ruleId: m.rule.id });
      const next = sameSitePath(m.target, site);
      if (!next) break;
      const k = next.toLowerCase().replace(/\/+$/, '') || '/';
      if (seen.has(k) || k === (cur.toLowerCase().replace(/\/+$/, '') || '/')) {
        loop = true;
        break;
      }
      seen.add(cur.toLowerCase().replace(/\/+$/, '') || '/');
      cur = next;
    }
    return { hops, loop, final: hops.at(-1)?.to ?? null };
  } finally {
    rules = saved.rules;
    exact = saved.exact;
    wild = saved.wild;
  }
}

/** The path of a target on the same site (null for another site / host). */
export function sameSitePath(target: string, site: SiteKey): string | null {
  if (target.startsWith('/')) return target.split(/[?#]/)[0];
  try {
    const u = new URL(target);
    const own = new URL(config.siteOrigins[site]);
    const bare = (h: string) => h.replace(/^www\./, '');
    return bare(u.hostname) === bare(own.hostname) ? u.pathname : null;
  } catch {
    return null;
  }
}

/** Loops are errors; chains (A → B → C) are warnings. */
export function checkRedirects(list: Redirect[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const r of list) {
    if (!r.enabled || r.from.endsWith('*')) continue;
    for (const site of r.site === 'all' ? (['main', 'shop'] as const) : [r.site]) {
      const t = traceRedirects(site, r.from, list);
      if (t.loop) errors.push(`${r.from} → ${r.to} makes a redirect loop on the ${site === 'main' ? 'main site' : 'shop'}.`);
      else if (t.hops.length > 1) warnings.push(`${r.from} redirects ${t.hops.length} times before it lands on ${t.final}. Point it straight at the final address.`);
    }
  }
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

// ---------------------------------------------------------------------------
// Middleware (index.ts)
// ---------------------------------------------------------------------------
export function redirectMiddleware(siteOf: (req: Request) => SiteKey, skip: (req: Request) => boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !rules.length || skip(req)) return next();
    const m = findRedirect(siteOf(req), req.path);
    if (!m) return next();
    let target = m.target;
    const qs = req.originalUrl.slice(req.path.length);
    if (qs && !target.includes('?')) target += qs.startsWith('?') ? qs : '';
    const prev = pending.get(m.rule.id);
    pending.set(m.rule.id, { n: (prev?.n ?? 0) + 1, at: new Date().toISOString() });
    res.set('Cache-Control', m.rule.type === 301 || m.rule.type === 308 ? 'public, max-age=3600' : 'no-store');
    res.redirect(m.rule.type, target);
  };
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------
const CSV_HEADER = ['from', 'to', 'type', 'site', 'enabled', 'note', 'hits', 'lastHitAt'];
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const redirectsToCsv = (list: Redirect[]) =>
  [CSV_HEADER.join(','), ...list.map((r) => [r.from, r.to, r.type, r.site, r.enabled, r.note, r.hits, r.lastHitAt ?? ''].map(csvCell).join(','))].join('\r\n') + '\r\n';

/** RFC 4180-ish parser: quoted cells, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}
