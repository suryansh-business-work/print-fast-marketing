/**
 * The host agent (deploy/remote/pf-domain-sync.sh, a systemd timer on the VPS,
 * every minute) and what the CMS keeps for it:
 *
 *  - GET  /api/cms/domains/sync/plan    custom domains to configure in Nginx,
 *    the SSL renew window, the full-check schedule and pending "Renew now" /
 *    "Check now" requests.
 *  - POST /api/cms/domains/sync/report  per-domain Nginx/SSL status and every
 *    certificate on the server with its expiry.
 *
 * Both are protected by a shared token (CMS_DOMAIN_SYNC_TOKEN, created by
 * provision.sh in /etc/pf/domain-sync.token) and only accepted over loopback
 * without proxy headers (routes/domainSync.ts).
 *
 * Stored in two Mixed fields of the settings document, written with atomic
 * operators so a report arriving every minute never races an admin edit of
 * the domain list (settings.domains).
 */
import crypto from 'node:crypto';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc, Setting } from '../models/Setting.js';
import { loadDomains, serverAddresses } from './domains.js';

export const RENEW_WINDOW = { min: 5, max: 60, default: 30 } as const;
export const CHECK_EVERY = { min: 1, max: 7, default: 3 } as const;
/** Certificates this close to expiry are force-renewed by the agent, whatever the schedule. */
export const FORCE_RENEW_DAYS = 5;
/** No report for this long: the agent is not running. */
export const STALE_AFTER_MS = 5 * 60_000;

export const CERT_NAME_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;

export interface SslSettings {
  renewWindowDays: number;
  checkEveryDays: number;
  /** Certificate names queued by "Renew now"; removed when the agent reports them done. */
  forceRenew: string[];
  /** "Check now": a full certificate pass is due at the next agent run. */
  checkRequestedAt: string | null;
  updatedAt: string | null;
}

export const sslSettingsSchema = yup.object({
  renewWindowDays: yup
    .number()
    .typeError('Enter a number of days')
    .integer()
    .min(RENEW_WINDOW.min, `At least ${RENEW_WINDOW.min} days`)
    .max(RENEW_WINDOW.max, `At most ${RENEW_WINDOW.max} days`)
    .default(RENEW_WINDOW.default),
  checkEveryDays: yup
    .number()
    .typeError('Enter a number of days')
    .integer()
    .min(CHECK_EVERY.min, `At least every ${CHECK_EVERY.min} day`)
    .max(CHECK_EVERY.max, `At most every ${CHECK_EVERY.max} days`)
    .default(CHECK_EVERY.default),
});

const clamp = (v: unknown, lim: { min: number; max: number; default: number }) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(lim.max, Math.max(lim.min, n)) : lim.default;
};

function castSsl(raw: unknown): SslSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SslSettings>;
  return {
    renewWindowDays: clamp(r.renewWindowDays ?? RENEW_WINDOW.default, RENEW_WINDOW),
    checkEveryDays: clamp(r.checkEveryDays ?? CHECK_EVERY.default, CHECK_EVERY),
    forceRenew: Array.isArray(r.forceRenew) ? r.forceRenew.filter((n): n is string => typeof n === 'string' && CERT_NAME_RX.test(n)).slice(0, 50) : [],
    checkRequestedAt: typeof r.checkRequestedAt === 'string' ? r.checkRequestedAt : null,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : null,
  };
}

/** The raw collection: dotted $addToSet/$pull on Mixed fields without Mongoose casting. */
const coll = () => Setting.collection;

/** Makes sure settings.ssl is an object, so dotted updates work. */
async function ensureSsl() {
  await getSettingsDoc();
  await coll().updateOne(
    { key: 'main', $or: [{ ssl: null }, { ssl: { $exists: false } }, { ssl: { $not: { $type: 'object' } } }] },
    { $set: { ssl: castSsl(null) } },
  );
}

export async function loadSsl(): Promise<SslSettings> {
  const doc = await coll().findOne({ key: 'main' }, { projection: { ssl: 1 } });
  return castSsl(doc?.ssl);
}

export async function saveSslSettings(input: { renewWindowDays: number; checkEveryDays: number }) {
  await ensureSsl();
  await coll().updateOne(
    { key: 'main' },
    {
      $set: {
        'ssl.renewWindowDays': clamp(input.renewWindowDays, RENEW_WINDOW),
        'ssl.checkEveryDays': clamp(input.checkEveryDays, CHECK_EVERY),
        'ssl.updatedAt': new Date().toISOString(),
      },
    },
  );
  return loadSsl();
}

export async function queueRenew(certName: string) {
  await ensureSsl();
  await coll().updateOne({ key: 'main' }, { $addToSet: { 'ssl.forceRenew': certName } });
  return loadSsl();
}

export async function requestCheck() {
  await ensureSsl();
  await coll().updateOne({ key: 'main' }, { $set: { 'ssl.checkRequestedAt': new Date().toISOString() } });
  return loadSsl();
}

// ---------------------------------------------------------------------------
// Agent auth
// ---------------------------------------------------------------------------
export function syncTokenOk(given: string | undefined) {
  const want = config.domainSyncToken;
  if (!want || !given) return false;
  const a = crypto.createHash('sha256').update(want).digest();
  const b = crypto.createHash('sha256').update(given).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------
const APP_FOR_SITE = { main: 'print-fast-main', shop: 'print-fast-shop' } as const;

export async function buildPlan() {
  const [state, ssl, ip] = await Promise.all([loadDomains(), loadSsl(), serverAddresses()]);
  return {
    generation: state.generation,
    serverIpv4: ip.ipv4,
    renewWindowDays: ssl.renewWindowDays,
    checkEveryDays: ssl.checkEveryDays,
    forceRenewDays: FORCE_RENEW_DAYS,
    forceRenew: ssl.forceRenew,
    checkRequestedAt: ssl.checkRequestedAt,
    domains: state.items.map((d) => ({
      host: d.host,
      app: APP_FOR_SITE[d.site],
      mode: d.mode,
      redirectTo: d.mode === 'redirect' ? d.redirectTo : '',
    })),
  };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const isoOrNull = yup.string().nullable().default(null).max(40);

export const reportSchema = yup.object({
  generation: yup.number().integer().min(0).default(0),
  appliedAt: isoOrNull,
  agentVersion: yup.string().max(40).default(''),
  nginxOk: yup.boolean().default(true),
  error: yup.string().max(4000).nullable().default(null),
  lastFullCheckAt: isoOrNull,
  lastFullCheckOutput: yup.string().max(8000).default(''),
  forceRenewDone: yup.array(yup.string().max(200).defined()).max(50).default([]),
  results: yup
    .array(
      yup.object({
        host: yup.string().max(253).required(),
        nginx: yup.string().oneOf(['ok', 'error', 'pending']).default('ok'),
        ssl: yup.string().oneOf(['active', 'pending-dns', 'error', 'none']).default('none'),
        message: yup.string().max(2000).default(''),
      }),
    )
    .max(200)
    .default([]),
  certificates: yup
    .array(
      yup.object({
        name: yup.string().max(200).required(),
        domains: yup.array(yup.string().max(253).defined()).max(100).default([]),
        expiresAt: isoOrNull,
        daysLeft: yup.number().nullable().default(null),
        valid: yup.boolean().default(true),
      }),
    )
    .max(200)
    .default([]),
});
export type SyncReport = yup.InferType<typeof reportSchema>;

export async function storeReport(report: SyncReport) {
  await ensureSsl();
  const receivedAt = new Date().toISOString();
  await coll().updateOne({ key: 'main' }, { $set: { domainSync: { ...report, receivedAt } } });
  const ssl = await loadSsl();
  // Done "Renew now" requests leave the queue; a "Check now" is done once a full pass ran after it.
  const update: Record<string, unknown> = {};
  const done = report.forceRenewDone.filter((n) => ssl.forceRenew.includes(n));
  if (done.length) update.$pull = { 'ssl.forceRenew': { $in: done } };
  if (ssl.checkRequestedAt && report.lastFullCheckAt && report.lastFullCheckAt >= ssl.checkRequestedAt) update.$set = { 'ssl.checkRequestedAt': null };
  if (Object.keys(update).length) await coll().updateOne({ key: 'main' }, update);
  return { receivedAt };
}

/** For the admin and MCP: what the agent last reported, plus the SSL settings. */
export async function syncStatus() {
  const doc = await coll().findOne({ key: 'main' }, { projection: { domainSync: 1, ssl: 1 } });
  const ssl = castSsl(doc?.ssl);
  const report = (doc?.domainSync ?? null) as (SyncReport & { receivedAt: string }) | null;
  const lastReportAt = report?.receivedAt ?? null;
  const stale = !lastReportAt || Date.now() - Date.parse(lastReportAt) > STALE_AFTER_MS;
  const lastFull = report?.lastFullCheckAt ?? null;
  const nextFull = lastFull ? new Date(Date.parse(lastFull) + ssl.checkEveryDays * 86_400_000).toISOString() : null;
  return {
    agent: {
      configured: !!config.domainSyncToken,
      lastReportAt,
      stale,
      message: !config.domainSyncToken
        ? 'The server agent token (CMS_DOMAIN_SYNC_TOKEN) is not set on this CMS: the agent is installed by the next deploy.'
        : !lastReportAt
          ? 'The server agent has not reported yet. It is installed by the next deploy and then runs every minute.'
          : stale
            ? 'The server agent has not reported for more than 5 minutes: it is not running. It is (re)installed by the next deploy.'
            : '',
      version: report?.agentVersion ?? '',
      appliedGeneration: report?.generation ?? null,
      nginxOk: report?.nginxOk ?? null,
      error: report?.error ?? null,
    },
    results: report?.results ?? [],
    certificates: report?.certificates ?? [],
    ssl: {
      ...ssl,
      forceRenewDays: FORCE_RENEW_DAYS,
      lastFullCheckAt: lastFull,
      nextFullCheckAt: ssl.checkRequestedAt ? 'now' : nextFull,
      lastFullCheckOutput: report?.lastFullCheckOutput ?? '',
      limits: { renewWindow: RENEW_WINDOW, checkEvery: CHECK_EVERY },
    },
  };
}
