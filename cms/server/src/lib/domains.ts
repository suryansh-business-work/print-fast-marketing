/**
 * Domains & DNS (Settings → Domains & DNS): the domains the websites answer on,
 * the A / AAAA record each needs, DNS + HTTPS checks, and optional Cloudflare
 * integration to create or update the A record.
 *
 * The app never edits Nginx or certificates: a brand-new domain also needs an
 * entry in deploy/apps.json (vhost + Let's Encrypt certificate) at the next deploy.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { HttpError } from './http.js';

export const DOMAIN_SITES = ['main', 'shop', 'blog', 'redirect'] as const;
export type DomainSite = (typeof DOMAIN_SITES)[number];

export interface Domain {
  id: string;
  host: string;
  site: DomainSite;
  redirectTo: string;
  primary: boolean;
  notes: string;
  /** Cloudflare zone this host belongs to (set when an A record is written through Cloudflare). */
  zoneId: string;
}

export interface DomainsState {
  items: Domain[];
  cloudflare: { tokenEnc: string; verifiedAt: string | null; tokenHint: string };
  seededAt: string | null;
}

export const newDomainId = () => crypto.randomBytes(6).toString('hex');

const HOST_RX = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/i;

export const domainSchema = yup.object({
  host: yup
    .string()
    .trim()
    .lowercase()
    .required('Enter a domain, like print-fast.com')
    .transform((v: string) => (v ? v.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/\.$/, '').toLowerCase() : v))
    .matches(HOST_RX, 'Enter a domain name like print-fast.com or shop.print-fast.com'),
  site: yup.string().oneOf([...DOMAIN_SITES], 'Pick what this domain serves').default('main'),
  redirectTo: yup
    .string()
    .trim()
    .default('')
    .max(500)
    .when('site', {
      is: 'redirect',
      then: (s) => s.required('Enter where this domain redirects').matches(/^https?:\/\/[^\s]+$/i, 'Use a full https:// address'),
    }),
  primary: yup.boolean().default(false),
  notes: yup.string().trim().max(500).default(''),
});

// ---------------------------------------------------------------------------
// Seed: deploy/apps.json when it is on disk (dev), otherwise the production list.
// ---------------------------------------------------------------------------
const FALLBACK_SEED: Array<Omit<Domain, 'id' | 'zoneId'>> = [
  { host: 'print-fast.com', site: 'main', redirectTo: '', primary: true, notes: 'Marketing website (also serves /blog, /admin and the CMS API).' },
  { host: 'www.print-fast.com', site: 'redirect', redirectTo: 'https://print-fast.com', primary: false, notes: 'Redirects to the apex domain.' },
  { host: 'marketing.print-fast.com', site: 'redirect', redirectTo: 'https://print-fast.com', primary: false, notes: 'Old address; redirects to the apex domain.' },
  { host: 'shop.print-fast.com', site: 'shop', redirectTo: '', primary: true, notes: 'Shop website.' },
];

function seedFromManifest(): Array<Omit<Domain, 'id' | 'zoneId'>> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (let dir = here, i = 0; i < 6; i++, dir = path.dirname(dir)) {
    const file = path.join(dir, 'deploy', 'apps.json');
    if (!fs.existsSync(file)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as { apps?: Array<{ name: string; domain?: string; aliases?: string[]; title?: string }> };
      const out: Array<Omit<Domain, 'id' | 'zoneId'>> = [];
      for (const app of manifest.apps ?? []) {
        const site: DomainSite | null = app.name === 'print-fast-main' ? 'main' : app.name === 'print-fast-shop' ? 'shop' : null;
        if (!site || !app.domain) continue;
        out.push({ host: app.domain, site, redirectTo: '', primary: true, notes: app.title ?? '' });
        for (const alias of app.aliases ?? []) out.push({ host: alias, site: 'redirect', redirectTo: `https://${app.domain}`, primary: false, notes: `Alias of ${app.domain}.` });
      }
      if (out.length) return out;
    } catch {
      /* fall through */
    }
  }
  return FALLBACK_SEED;
}

function castState(stored: unknown): DomainsState {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Partial<DomainsState>;
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter((d) => d && typeof d.host === 'string')
        .map((d) => ({
          id: String(d.id || newDomainId()),
          host: d.host,
          site: (DOMAIN_SITES as readonly string[]).includes(d.site) ? d.site : 'main',
          redirectTo: String(d.redirectTo ?? ''),
          primary: !!d.primary,
          notes: String(d.notes ?? ''),
          zoneId: String(d.zoneId ?? ''),
        }))
    : [];
  return {
    items,
    cloudflare: {
      tokenEnc: String(raw.cloudflare?.tokenEnc ?? ''),
      verifiedAt: raw.cloudflare?.verifiedAt ?? null,
      tokenHint: String(raw.cloudflare?.tokenHint ?? ''),
    },
    seededAt: raw.seededAt ?? null,
  };
}

export async function loadDomains(): Promise<DomainsState> {
  const doc = await getSettingsDoc();
  const state = castState(doc.domains);
  if (!state.seededAt) {
    state.items = seedFromManifest().map((d) => ({ ...d, id: newDomainId(), zoneId: '' }));
    state.seededAt = new Date().toISOString();
    await saveDomains(state);
  }
  return state;
}

export async function saveDomains(state: DomainsState) {
  const doc = await getSettingsDoc();
  doc.set('domains', state);
  doc.markModified('domains');
  await doc.save();
  return state;
}

/** Without secrets, for the admin. */
export const publicDomains = (s: DomainsState) => ({
  items: s.items,
  cloudflare: { connected: !!s.cloudflare.tokenEnc, verifiedAt: s.cloudflare.verifiedAt, tokenHint: s.cloudflare.tokenHint },
});

// ---------------------------------------------------------------------------
// Server address
// ---------------------------------------------------------------------------
let resolvedIp: { at: number; v4: string; v6: string } | null = null;

/** The IP addresses an A / AAAA record should point at. */
export async function serverAddresses(): Promise<{ ipv4: string; ipv6: string; source: 'env' | 'dns' | 'none' }> {
  if (config.serverIpv4) return { ipv4: config.serverIpv4, ipv6: config.serverIpv6, source: 'env' };
  if (!resolvedIp || Date.now() - resolvedIp.at > 10 * 60_000) {
    const host = new URL(config.siteOrigins.main).hostname;
    const v4 = await dns.resolve4(host).catch(() => [] as string[]);
    const v6 = config.serverIpv6 ? [config.serverIpv6] : [];
    resolvedIp = { at: Date.now(), v4: v4[0] ?? '', v6: v6[0] ?? '' };
  }
  return { ipv4: resolvedIp.v4, ipv6: resolvedIp.v6, source: resolvedIp.v4 ? 'dns' : 'none' };
}

/** Name of the record inside its zone: "@" for the apex, "shop" for shop.print-fast.com. */
export function recordName(host: string, zone?: string) {
  const z = zone ?? host.split('.').slice(-2).join('.');
  if (host === z) return '@';
  return host.endsWith(`.${z}`) ? host.slice(0, -(z.length + 1)) : host;
}

// ---------------------------------------------------------------------------
// DNS check
// ---------------------------------------------------------------------------
const RESOLVERS: Array<{ name: string; servers: string[] | null }> = [
  { name: 'Server default', servers: null },
  { name: 'Cloudflare (1.1.1.1)', servers: ['1.1.1.1'] },
  { name: 'Google (8.8.8.8)', servers: ['8.8.8.8'] },
];

const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

async function lookup(servers: string[] | null, host: string) {
  const r = new dns.Resolver({ timeout: 3000, tries: 1 });
  if (servers) r.setServers(servers);
  const safe = <T>(p: Promise<T>, fb: T) => withTimeout(p.catch(() => fb), 5000, fb);
  const [a, aaaa, cname] = await Promise.all([
    safe(r.resolve4(host), [] as string[]),
    safe(r.resolve6(host), [] as string[]),
    safe(r.resolveCname(host), [] as string[]),
  ]);
  return { a, aaaa, cname };
}

async function httpsCheck(host: string) {
  const started = Date.now();
  try {
    const res = await fetch(`https://${host}/`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'PrintFast-CMS/1.0 (domain check)' } });
    return { ok: res.status < 500, tls: true, status: res.status, location: res.headers.get('location') ?? '', ms: Date.now() - started, error: '' };
  } catch (err) {
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    const code = cause?.code ?? '';
    const tlsError = /CERT|SSL|TLS|ERR_TLS|UNABLE_TO_VERIFY|SELF_SIGNED|HOSTNAME/i.test(code + (cause?.message ?? ''));
    return {
      ok: false,
      tls: false,
      status: 0,
      location: '',
      ms: Date.now() - started,
      error: tlsError ? `Certificate problem (${code || 'TLS'}): the domain has no valid HTTPS certificate on this server yet.` : cause?.message || (err as Error).message || 'Not reachable',
    };
  }
}

export async function checkDomain(host: string, opts: { smtpFromDomain?: string } = {}) {
  const want = await serverAddresses();
  const resolvers = await Promise.all(
    RESOLVERS.map(async (r) => {
      const res = await lookup(r.servers, host);
      return {
        resolver: r.name,
        ...res,
        matches: !!want.ipv4 && res.a.includes(want.ipv4),
        ipv6Matches: want.ipv6 ? res.aaaa.includes(want.ipv6) : null,
      };
    }),
  );
  const apex = host.split('.').slice(-2).join('.');
  const r = new dns.Resolver({ timeout: 3000, tries: 1 });
  r.setServers(['1.1.1.1', '8.8.8.8']);
  const safe = <T>(p: Promise<T>, fb: T) => withTimeout(p.catch(() => fb), 5000, fb);
  const [mx, txt, ns, dmarc] = await Promise.all([
    safe(r.resolveMx(apex), [] as Array<{ exchange: string; priority: number }>),
    safe(r.resolveTxt(host), [] as string[][]),
    safe(r.resolveNs(apex), [] as string[]),
    safe(r.resolveTxt(`_dmarc.${apex}`), [] as string[][]),
  ]);
  const txtFlat = txt.map((t) => t.join(''));
  const spf = txtFlat.find((t) => /^v=spf1/i.test(t)) ?? '';
  const dmarcRec = dmarc.map((t) => t.join('')).find((t) => /^v=DMARC1/i.test(t)) ?? '';

  let mail: { domain: string; spf: string; dmarc: string; spfOk: boolean; dmarcOk: boolean } | null = null;
  if (opts.smtpFromDomain) {
    const d = opts.smtpFromDomain;
    const [t, dm] = await Promise.all([safe(r.resolveTxt(d), [] as string[][]), safe(r.resolveTxt(`_dmarc.${d}`), [] as string[][])]);
    const s = t.map((x) => x.join('')).find((x) => /^v=spf1/i.test(x)) ?? '';
    const m = dm.map((x) => x.join('')).find((x) => /^v=DMARC1/i.test(x)) ?? '';
    // SPF should end in ~all or -all; DMARC should exist (p=none only monitors).
    mail = { domain: d, spf: s, dmarc: m, spfOk: !!s && /[~-]all\s*$/i.test(s), dmarcOk: !!m };
  }

  const https = await httpsCheck(host);
  const propagated = resolvers.filter((x) => x.matches).length;
  return {
    host,
    expected: want,
    resolvers,
    propagation: { matching: propagated, total: resolvers.length, complete: propagated === resolvers.length },
    status: !want.ipv4 ? 'unknown' : propagated === resolvers.length ? 'ok' : propagated === 0 ? (resolvers.some((x) => x.a.length) ? 'mismatch' : 'missing') : 'propagating',
    https,
    records: { mx: mx.sort((a, b) => a.priority - b.priority), txt: txtFlat, ns, spf, dmarc: dmarcRec },
    mail,
    checkedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Cloudflare
// ---------------------------------------------------------------------------
const CF = 'https://api.cloudflare.com/client/v4';

interface CfResponse<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T;
}

async function cf<T>(token: string, method: string, p: string, body?: unknown): Promise<T> {
  let res: globalThis.Response;
  try {
    res = await fetch(`${CF}${p}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, 'Could not reach Cloudflare. Try again in a minute.');
  }
  const data = (await res.json().catch(() => null)) as CfResponse<T> | null;
  if (!res.ok || !data?.success) {
    const msg = data?.errors?.map((e) => e.message).join('; ') || `Cloudflare answered ${res.status}`;
    throw new HttpError(res.status === 401 || res.status === 403 ? 400 : 502, `Cloudflare: ${msg}`);
  }
  return data.result;
}

export const tokenHint = (t: string) => (t.length > 8 ? `…${t.slice(-4)}` : '…');

export async function verifyCloudflareToken(token: string) {
  const r = await cf<{ status: string }>(token, 'GET', '/user/tokens/verify');
  if (r.status !== 'active') throw new HttpError(400, `Cloudflare: this token is ${r.status}.`);
  return true;
}

export const cloudflareToken = (s: DomainsState) => decryptSecret(s.cloudflare.tokenEnc);

export async function cloudflareZones(token: string) {
  const zones = await cf<Array<{ id: string; name: string; status: string; name_servers?: string[] }>>(token, 'GET', '/zones?per_page=50');
  return zones.map((z) => ({ id: z.id, name: z.name, status: z.status, nameServers: z.name_servers ?? [] }));
}

/** The zone a host belongs to (longest matching zone name). */
export async function zoneFor(token: string, host: string) {
  const zones = await cloudflareZones(token);
  return zones.filter((z) => host === z.name || host.endsWith(`.${z.name}`)).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

interface CfRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
  ttl: number;
}

export async function cloudflareRecords(token: string, zoneId: string, host: string) {
  const list = await cf<CfRecord[]>(token, 'GET', `/zones/${encodeURIComponent(zoneId)}/dns_records?name=${encodeURIComponent(host)}&per_page=100`);
  return list.map((r) => ({ id: r.id, type: r.type, name: r.name, content: r.content, proxied: r.proxied, ttl: r.ttl }));
}

/** Create or update the A (and AAAA, when an IPv6 is configured) record of a host. */
export async function upsertARecord(token: string, host: string, opts: { proxied: boolean; ttl: number; ipv4: string; ipv6?: string }) {
  const zone = await zoneFor(token, host);
  if (!zone) throw new HttpError(404, `None of the Cloudflare zones this token can see covers ${host}. Add the domain to Cloudflare first, or give the token access to its zone.`);
  const existing = await cloudflareRecords(token, zone.id, host);
  const results: Array<{ type: string; action: 'created' | 'updated' | 'unchanged'; content: string }> = [];
  const conflicting = existing.filter((r) => r.type === 'CNAME');
  if (conflicting.length) throw new HttpError(409, `${host} has a CNAME record in Cloudflare; remove it before adding an A record.`);
  for (const [type, content] of [['A', opts.ipv4], ['AAAA', opts.ipv6 ?? '']] as const) {
    if (!content) continue;
    const body = { type, name: host, content, proxied: opts.proxied, ttl: opts.proxied ? 1 : opts.ttl };
    const same = existing.filter((r) => r.type === type);
    if (same.length) {
      const first = same[0];
      if (first.content === content && first.proxied === opts.proxied) {
        results.push({ type, action: 'unchanged', content });
      } else {
        await cf(token, 'PUT', `/zones/${zone.id}/dns_records/${first.id}`, body);
        results.push({ type, action: 'updated', content });
      }
      // Extra A records would round-robin visitors to other servers.
      for (const extra of same.slice(1)) await cf(token, 'DELETE', `/zones/${zone.id}/dns_records/${extra.id}`);
    } else {
      await cf(token, 'POST', `/zones/${zone.id}/dns_records`, body);
      results.push({ type, action: 'created', content });
    }
  }
  return { zone, results };
}

export const storeCloudflareToken = (s: DomainsState, token: string) => {
  s.cloudflare = { tokenEnc: token ? encryptSecret(token) : '', verifiedAt: token ? new Date().toISOString() : null, tokenHint: token ? tokenHint(token) : '' };
  return s;
};
