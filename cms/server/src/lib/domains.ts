/**
 * Domains & DNS (Settings → Domains & DNS).
 *
 * Two kinds of hostnames:
 *  - Built-in: the deploy-managed hosts of deploy/apps.json (print-fast.com,
 *    www., shop., roas., marketing.). Listed read-only; Nginx and their
 *    certificates are set up by deploy/remote/provision.sh at every deploy.
 *  - Custom: domains and subdomains added here. Each one is either served by
 *    the main or the shop website, or 301-redirected. They are "managed": the
 *    host agent deploy/remote/pf-domain-sync.sh pulls the list every minute
 *    (GET /api/cms/domains/sync/plan), writes their Nginx vhost and issues a
 *    Let's Encrypt certificate as soon as their A record points at the server.
 *
 * Plus the A / AAAA records each host needs, DNS + HTTPS checks, and optional
 * Cloudflare integration to manage DNS records of zones hosted there.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import dns from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { HttpError } from './http.js';
import type { SiteKey } from './pageSchema.js';

export const DOMAIN_SITES = ['main', 'shop'] as const;
export const DOMAIN_MODES = ['serve', 'redirect'] as const;
export const DOMAIN_KINDS = ['domain', 'subdomain'] as const;
export type DomainMode = (typeof DOMAIN_MODES)[number];
export type DomainKind = (typeof DOMAIN_KINDS)[number];

/** A custom domain or subdomain added in the CMS. */
export interface Domain {
  id: string;
  host: string;
  kind: DomainKind;
  /** For a subdomain: the domain it belongs to (e.g. print-fast.com). */
  parent: string;
  /** Which website answers (mode 'serve'). */
  site: SiteKey;
  mode: DomainMode;
  /** mode 'redirect': where to send visitors (https://…, no trailing slash; the path is kept). */
  redirectTo: string;
  /** Nginx + SSL handled by the host agent. Always true for custom domains. */
  managed: true;
  notes: string;
  /** Cloudflare zone this host belongs to (set when a record is written through Cloudflare). */
  zoneId: string;
  createdAt: string;
  updatedAt: string;
}

/** A deploy-managed hostname from deploy/apps.json (read-only in the CMS). */
export interface BuiltInHost {
  host: string;
  app: string;
  title: string;
  /** The website it serves (null: ROAS apps and other non-website apps). */
  site: SiteKey | null;
  role: 'primary' | 'alias';
}

export interface DomainsState {
  items: Domain[];
  cloudflare: { tokenEnc: string; verifiedAt: string | null; tokenHint: string };
  seededAt: string | null;
  /** Bumped on every change of the custom domain list (the host agent reports which one it applied). */
  generation: number;
}

export const newDomainId = () => crypto.randomBytes(6).toString('hex');

export const HOST_RX = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/i;
/** One or more DNS labels (offers, or eu.offers). */
export const LABEL_RX = /^(?=.{1,190}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
/**
 * A redirect target. Deliberately strict: it ends up verbatim in an Nginx
 * `return 301 …$request_uri;` line, so no spaces, quotes, `;`, `{`, `}` or `$`.
 */
export const REDIRECT_RX = /^https?:\/\/[a-z0-9.-]+(:\d{2,5})?(\/[A-Za-z0-9._~/%+-]*)?$/i;

export const normalizeHost = (v: string) =>
  v ? v.trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '') : v;

const redirectField = yup
  .string()
  .trim()
  .default('')
  .max(500)
  .transform((v: string) => (v ? v.replace(/\/+$/, '') : v))
  .when('mode', {
    is: 'redirect',
    then: (s) => s.required('Enter where this domain redirects').matches(REDIRECT_RX, 'Use a full address like https://print-fast.com (letters, numbers and / only)'),
  });

/** POST /domains: a new domain (optionally with www) or a subdomain of a listed domain. */
export const createDomainSchema = yup.object({
  kind: yup.string().oneOf([...DOMAIN_KINDS]).default('domain'),
  host: yup
    .string()
    .default('')
    .transform(normalizeHost)
    .when('kind', {
      is: 'domain',
      then: (s) => s.required('Enter a domain, like example.com').matches(HOST_RX, 'Enter a domain name like example.com'),
    }),
  parent: yup
    .string()
    .default('')
    .transform(normalizeHost)
    .when('kind', { is: 'subdomain', then: (s) => s.required('Pick the domain this subdomain belongs to') }),
  label: yup
    .string()
    .trim()
    .lowercase()
    .default('')
    .when('kind', {
      is: 'subdomain',
      then: (s) => s.required('Enter the subdomain, like offers').matches(LABEL_RX, 'Letters, numbers and hyphens only, like offers'),
    }),
  site: yup.string().oneOf([...DOMAIN_SITES], 'Pick the website').default('main'),
  mode: yup.string().oneOf([...DOMAIN_MODES]).default('serve'),
  redirectTo: redirectField,
  /** kind 'domain': also add www.<host>, redirecting to the domain. */
  www: yup.boolean().default(false),
  notes: yup.string().trim().max(500).default(''),
});

/** Any hostname (DNS check). */
export const domainSchemaHost = yup
  .string()
  .default('')
  .transform(normalizeHost)
  .required('Enter a domain, like print-fast.com')
  .matches(HOST_RX, 'Enter a domain name like print-fast.com or shop.print-fast.com');

/** PUT /domains/:id. The host itself never changes (remove and add instead). */
export const updateDomainSchema = yup.object({
  site: yup.string().oneOf([...DOMAIN_SITES], 'Pick the website').default('main'),
  mode: yup.string().oneOf([...DOMAIN_MODES]).default('serve'),
  redirectTo: redirectField,
  notes: yup.string().trim().max(500).default(''),
});

// ---------------------------------------------------------------------------
// Built-in hosts: deploy/apps.json when it is on disk (dev), otherwise this
// copy of it (the production container does not ship the deploy folder).
// ---------------------------------------------------------------------------
const FALLBACK_BUILT_INS: BuiltInHost[] = [
  { host: 'print-fast.com', app: 'print-fast-main', title: 'Marketing website (also /blog, /admin and the CMS API)', site: 'main', role: 'primary' },
  { host: 'www.print-fast.com', app: 'print-fast-main', title: 'Alias: 301 to print-fast.com', site: 'main', role: 'alias' },
  { host: 'marketing.print-fast.com', app: 'print-fast-main', title: 'Alias: 301 to print-fast.com', site: 'main', role: 'alias' },
  { host: 'shop.print-fast.com', app: 'print-fast-shop', title: 'Shop website', site: 'shop', role: 'primary' },
  { host: 'roas.print-fast.com', app: 'roas-client', title: 'ROAS dashboard (UI)', site: null, role: 'primary' },
  { host: 'roas-server.print-fast.com', app: 'roas-server', title: 'ROAS API server', site: null, role: 'primary' },
];

const appSite = (name: string): SiteKey | null => (name === 'print-fast-main' ? 'main' : name === 'print-fast-shop' ? 'shop' : null);

let builtInCache: BuiltInHost[] | null = null;
export function builtInHosts(): BuiltInHost[] {
  if (builtInCache) return builtInCache;
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (let dir = here, i = 0; i < 6; i++, dir = path.dirname(dir)) {
    const file = path.join(dir, 'deploy', 'apps.json');
    if (!fs.existsSync(file)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as { apps?: Array<{ name: string; domain?: string; aliases?: string[]; title?: string }> };
      const out: BuiltInHost[] = [];
      for (const app of manifest.apps ?? []) {
        if (!app.domain) continue;
        out.push({ host: app.domain, app: app.name, title: app.title ?? app.name, site: appSite(app.name), role: 'primary' });
        for (const alias of app.aliases ?? []) out.push({ host: alias, app: app.name, title: `Alias: 301 to ${app.domain}`, site: appSite(app.name), role: 'alias' });
      }
      if (out.length) return (builtInCache = out);
    } catch {
      /* fall through */
    }
  }
  return (builtInCache = FALLBACK_BUILT_INS);
}

export const isBuiltInHost = (host: string) => builtInHosts().some((b) => b.host === host);

/** The registrable domain of a host (last two labels; good enough for .com/.in/.net hosts). */
export const apexOf = (host: string) => host.split('.').slice(-2).join('.');

/** Domains a subdomain can be added under: the apexes of built-in hosts plus custom domains. */
export function parentChoices(items: Domain[]): string[] {
  const set = new Set<string>();
  for (const b of builtInHosts()) set.add(apexOf(b.host));
  for (const d of items) if (d.kind === 'domain') set.add(d.host);
  return [...set].sort();
}

// ---------------------------------------------------------------------------
// Stored state
// ---------------------------------------------------------------------------
const nowIso = () => new Date().toISOString();

/**
 * Reads the stored list. Older versions stored the built-in hosts in the same
 * list with `site: main|shop|blog|redirect` and no `mode`: built-ins are
 * dropped (they come from builtInHosts()), anything else is converted.
 */
function castState(stored: unknown): DomainsState {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Partial<DomainsState> & { items?: Array<Record<string, unknown>> };
  const items: Domain[] = [];
  for (const d of Array.isArray(raw.items) ? raw.items : []) {
    if (!d || typeof d.host !== 'string') continue;
    const host = normalizeHost(d.host);
    if (!HOST_RX.test(host) || isBuiltInHost(host) || items.some((x) => x.host === host)) continue;
    const legacySite = String(d.site ?? 'main');
    const mode: DomainMode = d.mode === 'redirect' || d.mode === 'serve' ? d.mode : legacySite === 'redirect' ? 'redirect' : 'serve';
    const site: SiteKey = legacySite === 'shop' ? 'shop' : 'main';
    const redirectTo = String(d.redirectTo ?? '').replace(/\/+$/, '');
    items.push({
      id: String(d.id || newDomainId()),
      host,
      kind: d.kind === 'subdomain' ? 'subdomain' : 'domain',
      parent: String(d.parent ?? ''),
      site,
      // A redirect without a usable target would make an invalid Nginx line: serve instead.
      mode: mode === 'redirect' && !REDIRECT_RX.test(redirectTo) ? 'serve' : mode,
      redirectTo,
      managed: true,
      notes: String(d.notes ?? ''),
      zoneId: String(d.zoneId ?? ''),
      createdAt: String(d.createdAt ?? nowIso()),
      updatedAt: String(d.updatedAt ?? nowIso()),
    });
  }
  // Legacy rows have no kind: a host under another listed domain (or a built-in apex) is a subdomain.
  for (const d of items) {
    if (d.parent) continue;
    const parents = parentChoices(items).filter((p) => p !== d.host && d.host.endsWith(`.${p}`));
    if (parents.length) {
      d.kind = 'subdomain';
      d.parent = parents.sort((a, b) => b.length - a.length)[0];
    }
  }
  return {
    items,
    cloudflare: {
      tokenEnc: String(raw.cloudflare?.tokenEnc ?? ''),
      verifiedAt: raw.cloudflare?.verifiedAt ?? null,
      tokenHint: String(raw.cloudflare?.tokenHint ?? ''),
    },
    seededAt: raw.seededAt ?? null,
    generation: Number.isFinite(Number(raw.generation)) ? Number(raw.generation) : 0,
  };
}

export async function loadDomains(): Promise<DomainsState> {
  const doc = await getSettingsDoc();
  return castState(doc.domains);
}

export async function saveDomains(state: DomainsState, opts: { changed?: boolean } = {}) {
  if (opts.changed) state.generation = (state.generation || 0) + 1;
  const doc = await getSettingsDoc();
  doc.set('domains', state);
  doc.markModified('domains');
  await doc.save();
  setHostMap(state.items);
  return state;
}

/** Without secrets, for the admin. */
export const publicDomains = (s: DomainsState) => ({
  items: s.items,
  generation: s.generation,
  builtIns: builtInHosts(),
  parents: parentChoices(s.items),
  cloudflare: { connected: !!s.cloudflare.tokenEnc, verifiedAt: s.cloudflare.verifiedAt, tokenHint: s.cloudflare.tokenHint },
});

// ---------------------------------------------------------------------------
// Host → website map (index.ts siteForHost): custom serve-domains answer as
// their website. Refreshed on every save and at start-up.
// ---------------------------------------------------------------------------
let hostMap = new Map<string, SiteKey>();

function setHostMap(items: Domain[]) {
  const next = new Map<string, SiteKey>();
  for (const b of builtInHosts()) if (b.site) next.set(b.host, b.site);
  for (const d of items) if (d.mode === 'serve') next.set(d.host, d.site);
  hostMap = next;
}

export async function refreshHostMap() {
  setHostMap((await loadDomains()).items);
}

/** The website a request's hostname belongs to; anything unknown is the main website. */
export function siteForHostname(hostname: string): SiteKey {
  const h = normalizeHost(hostname || '');
  if (h === new URL(config.siteOrigins.shop).hostname) return 'shop';
  return hostMap.get(h) ?? 'main';
}

/** An https origin of a custom domain that serves a website (forms CORS). */
export function isCustomServeOrigin(origin: string) {
  try {
    const u = new URL(origin);
    return u.protocol === 'https:' && !u.port && hostMap.has(u.hostname) && !isBuiltInHost(u.hostname);
  } catch {
    return false;
  }
}

/** Checks for a new host; throws a field error. */
export function assertNewHost(items: Domain[], host: string, field = 'host') {
  if (!HOST_RX.test(host)) throw new HttpError(400, 'Not a valid domain name', { [field]: 'Not a valid domain name' });
  if (isBuiltInHost(host)) throw new HttpError(409, `${host} is a built-in domain, managed by the deploy (deploy/apps.json).`, { [field]: 'Built-in domain (managed by the deploy)' });
  if (items.some((d) => d.host === host)) throw new HttpError(409, `${host} is already listed.`, { [field]: 'Already listed' });
  if (net.isIP(host)) throw new HttpError(400, 'Use a domain name, not an IP address.', { [field]: 'Use a domain name' });
}

/** A redirect that points at its own host would loop forever. */
export function assertRedirectTarget(host: string, mode: string, redirectTo: string) {
  if (mode !== 'redirect') return;
  try {
    if (new URL(redirectTo).hostname === host) throw new HttpError(400, 'A domain cannot redirect to itself.', { redirectTo: 'Points back at this domain' });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Use a full https:// address', { redirectTo: 'Use a full https:// address' });
  }
}

// ---------------------------------------------------------------------------
// Who hosts a domain's DNS (from its NS records), so the admin can say where
// to add the record — and be honest when there is no API to do it for you.
// ---------------------------------------------------------------------------
const PROVIDERS: Array<{ rx: RegExp; name: string; api: 'cloudflare' | null; where: string }> = [
  { rx: /messagingengine\.com$/i, name: 'Fastmail', api: null, where: 'Fastmail → Settings → Domains → (the domain) → DNS → Custom DNS records' },
  { rx: /cloudflare\.com$/i, name: 'Cloudflare', api: 'cloudflare', where: 'Cloudflare → (the domain) → DNS → Records' },
  { rx: /domaincontrol\.com$/i, name: 'GoDaddy', api: null, where: 'GoDaddy → My Products → (the domain) → DNS' },
  { rx: /registrar-servers\.com$/i, name: 'Namecheap', api: null, where: 'Namecheap → Domain List → Manage → Advanced DNS' },
  { rx: /awsdns/i, name: 'Amazon Route 53', api: null, where: 'AWS console → Route 53 → Hosted zones' },
  { rx: /googledomains\.com$|squarespacedns|nsone\.net$/i, name: 'Squarespace / Google Domains', api: null, where: 'Squarespace → Domains → DNS settings' },
  { rx: /hostinger|dns-parking\.com$/i, name: 'Hostinger', api: null, where: 'Hostinger → Domains → DNS / Nameservers' },
  { rx: /digitalocean\.com$/i, name: 'DigitalOcean', api: null, where: 'DigitalOcean → Networking → Domains' },
];

const nsCache = new Map<string, { at: number; value: { name: string; ns: string[]; api: 'cloudflare' | null; where: string } }>();

export async function dnsProvider(apex: string) {
  const hit = nsCache.get(apex);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.value;
  const r = new dns.Resolver({ timeout: 3000, tries: 1 });
  r.setServers(['1.1.1.1', '8.8.8.8']);
  const ns = await Promise.race([
    r.resolveNs(apex).catch(() => [] as string[]),
    new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 4000)),
  ]);
  const p = PROVIDERS.find((x) => ns.some((n) => x.rx.test(n.replace(/\.$/, ''))));
  const value = p
    ? { name: p.name, ns, api: p.api, where: p.where }
    : { name: ns.length ? 'Your DNS host' : 'Unknown', ns, api: null, where: 'Wherever the domain’s DNS is managed (the company its name servers belong to).' };
  nsCache.set(apex, { at: Date.now(), value });
  return value;
}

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

// ---------------------------------------------------------------------------
// Cloudflare: any DNS record of a listed domain (A, AAAA, CNAME, TXT, MX).
// ---------------------------------------------------------------------------
export const DNS_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX'] as const;

export const dnsRecordSchema = yup.object({
  type: yup.string().oneOf([...DNS_RECORD_TYPES], 'Pick a record type').required(),
  /** Relative to the domain: "@" (or empty) for the domain itself, "www", "_dmarc", or the full name. */
  name: yup.string().trim().lowercase().max(253).default('@'),
  content: yup.string().trim().required('Enter the value').max(2048),
  ttl: yup.number().integer().min(1).max(86400).default(3600),
  proxied: yup.boolean().default(false),
  priority: yup.number().integer().min(0).max(65535).default(10),
});
export type DnsRecordInput = yup.InferType<typeof dnsRecordSchema>;

/** Full record name for a name typed relative to a host. */
export function fqdnFor(host: string, name: string) {
  const n = (name || '@').replace(/\.$/, '');
  if (n === '@' || n === host) return host;
  if (n.endsWith(`.${host}`)) return n;
  return `${n}.${host}`;
}

export function checkRecordContent(r: DnsRecordInput) {
  const bad = (msg: string) => new HttpError(400, msg, { content: msg });
  if (r.type === 'A' && !net.isIPv4(r.content)) throw bad('An A record needs an IPv4 address, like 31.220.49.107');
  if (r.type === 'AAAA' && !net.isIPv6(r.content)) throw bad('An AAAA record needs an IPv6 address');
  if ((r.type === 'CNAME' || r.type === 'MX') && !HOST_RX.test(normalizeHost(r.content))) throw bad('Enter a host name, like mail.example.com');
}

/** Records of a zone at or below a host (the host itself, www.host, _dmarc.host, …). */
export async function cloudflareRecordsUnder(token: string, zoneId: string, host: string) {
  const list = await cf<Array<CfRecord & { priority?: number; zone_name?: string }>>(token, 'GET', `/zones/${encodeURIComponent(zoneId)}/dns_records?per_page=500`);
  return list
    .filter((r) => r.name === host || r.name.endsWith(`.${host}`))
    .map((r) => ({ id: r.id, type: r.type, name: r.name, content: r.content, proxied: r.proxied, ttl: r.ttl, priority: r.priority ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type));
}

export async function createCloudflareRecord(token: string, zoneId: string, host: string, input: DnsRecordInput) {
  const name = fqdnFor(host, input.name);
  if (!HOST_RX.test(name.replace(/^_/, 'x').replace(/\._/g, '.x'))) throw new HttpError(400, 'Not a valid record name', { name: 'Not a valid record name' });
  const proxiable = input.type === 'A' || input.type === 'AAAA' || input.type === 'CNAME';
  const body: Record<string, unknown> = {
    type: input.type,
    name,
    content: input.type === 'CNAME' || input.type === 'MX' ? normalizeHost(input.content) : input.content,
    ttl: proxiable && input.proxied ? 1 : input.ttl,
    proxied: proxiable ? input.proxied : false,
  };
  if (input.type === 'MX') body.priority = input.priority;
  const r = await cf<CfRecord>(token, 'POST', `/zones/${encodeURIComponent(zoneId)}/dns_records`, body);
  return { id: r.id, type: r.type, name: r.name, content: r.content, proxied: r.proxied, ttl: r.ttl };
}

export async function deleteCloudflareRecord(token: string, zoneId: string, host: string, recordId: string) {
  const rec = await cf<CfRecord>(token, 'GET', `/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(recordId)}`);
  if (rec.name !== host && !rec.name.endsWith(`.${host}`)) throw new HttpError(403, `That record (${rec.name}) does not belong to ${host}.`);
  await cf(token, 'DELETE', `/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(recordId)}`);
  return { id: rec.id, type: rec.type, name: rec.name, content: rec.content };
}
