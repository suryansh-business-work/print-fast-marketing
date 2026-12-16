import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getSettingsDoc } from '../models/Setting.js';
import {
  checkDomain,
  cloudflareRecords,
  cloudflareToken,
  cloudflareZones,
  domainSchema,
  loadDomains,
  newDomainId,
  publicDomains,
  recordName,
  saveDomains,
  serverAddresses,
  storeCloudflareToken,
  upsertARecord,
  verifyCloudflareToken,
  zoneFor,
  type Domain,
} from '../lib/domains.js';

/** Domains & DNS. Mounted at /api/cms/domains behind requireFeature('domains'). */
export const domainsRouter = Router();
domainsRouter.use(requireAuth, requirePermission('settings'));

const checkLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many checks. Wait a minute.' } });

/** The manual DNS record a host needs. */
async function requiredRecords(host: string) {
  const ip = await serverAddresses();
  const name = recordName(host);
  return [
    ...(ip.ipv4 ? [{ type: 'A', name, host, value: ip.ipv4, ttl: 3600 }] : []),
    ...(ip.ipv6 ? [{ type: 'AAAA', name, host, value: ip.ipv6, ttl: 3600 }] : []),
  ];
}

domainsRouter.get('/', ah(async (_req, res) => {
  const state = await loadDomains();
  const server = await serverAddresses();
  const records = Object.fromEntries(await Promise.all(state.items.map(async (d) => [d.id, await requiredRecords(d.host)] as const)));
  res.json({ ...publicDomains(state), server, records });
}));

const findOr404 = (items: Domain[], id: string) => {
  const i = items.findIndex((d) => d.id === id);
  if (i < 0) throw new HttpError(404, 'Domain not found');
  return i;
};

/** One primary per site. */
const settlePrimary = (items: Domain[], keep: Domain) => {
  if (keep.primary) for (const d of items) if (d.id !== keep.id && d.site === keep.site) d.primary = false;
};

domainsRouter.post('/', ah(async (req, res) => {
  const input = await validate(domainSchema, req.body);
  const state = await loadDomains();
  if (state.items.some((d) => d.host === input.host)) throw new HttpError(409, 'This domain is already listed', { host: 'Already listed' });
  if (state.items.length >= 100) throw new HttpError(400, 'Up to 100 domains');
  const item: Domain = { ...(input as Omit<Domain, 'id' | 'zoneId'>), id: newDomainId(), zoneId: '' };
  state.items.push(item);
  settlePrimary(state.items, item);
  await saveDomains(state);
  res.status(201).json({ item, records: await requiredRecords(item.host) });
}));

domainsRouter.put('/:id', ah(async (req, res) => {
  const input = await validate(domainSchema, req.body);
  const state = await loadDomains();
  const i = findOr404(state.items, String(req.params.id));
  if (state.items.some((d, j) => j !== i && d.host === input.host)) throw new HttpError(409, 'This domain is already listed', { host: 'Already listed' });
  state.items[i] = { ...state.items[i], ...(input as Partial<Domain>), zoneId: input.host === state.items[i].host ? state.items[i].zoneId : '' };
  settlePrimary(state.items, state.items[i]);
  await saveDomains(state);
  res.json({ item: state.items[i], records: await requiredRecords(state.items[i].host) });
}));

domainsRouter.delete('/:id', ah(async (req, res) => {
  const state = await loadDomains();
  const i = findOr404(state.items, String(req.params.id));
  state.items.splice(i, 1);
  await saveDomains(state);
  res.json({ ok: true });
}));

/** DNS (3 resolvers), HTTPS reachability, MX / TXT / SPF / DMARC. */
domainsRouter.post('/:id/check', checkLimiter, ah(async (req, res) => {
  const state = await loadDomains();
  const d = state.items[findOr404(state.items, String(req.params.id))];
  const s = await getSettingsDoc();
  const from = s.smtp?.fromEmail?.split('@')[1] ?? '';
  res.json({ check: await checkDomain(d.host, { smtpFromDomain: from || undefined }) });
}));

/** Check any host, listed or not (e.g. before adding it). */
domainsRouter.post('/check', checkLimiter, ah(async (req, res) => {
  const { host } = await validate(yup.object({ host: domainSchema.fields.host }), req.body);
  res.json({ check: await checkDomain(host as string), records: await requiredRecords(host as string) });
}));

// --- Cloudflare ---------------------------------------------------------------------
domainsRouter.put('/cloudflare/token', ah(async (req, res) => {
  const { token } = await validate(yup.object({ token: yup.string().trim().max(200).default('') }), req.body);
  const state = await loadDomains();
  if (token) await verifyCloudflareToken(token);
  storeCloudflareToken(state, token);
  await saveDomains(state);
  res.json(publicDomains(state).cloudflare);
}));

const needToken = async () => {
  const state = await loadDomains();
  const token = cloudflareToken(state);
  if (!token) throw new HttpError(400, 'Connect Cloudflare first (Settings → Domains & DNS → Cloudflare).');
  return { state, token };
};

domainsRouter.post('/cloudflare/test', ah(async (_req, res) => {
  const { state, token } = await needToken();
  await verifyCloudflareToken(token);
  state.cloudflare.verifiedAt = new Date().toISOString();
  await saveDomains(state);
  res.json({ ok: true, zones: await cloudflareZones(token) });
}));

domainsRouter.get('/cloudflare/zones', ah(async (_req, res) => {
  const { token } = await needToken();
  res.json({ zones: await cloudflareZones(token) });
}));

/** The Cloudflare records of a listed domain's host. */
domainsRouter.get('/:id/cloudflare', ah(async (req, res) => {
  const { state, token } = await needToken();
  const d = state.items[findOr404(state.items, String(req.params.id))];
  const zone = await zoneFor(token, d.host);
  if (!zone) return res.json({ zone: null, records: [] });
  res.json({ zone, records: await cloudflareRecords(token, zone.id, d.host) });
}));

/** Create / update the A (+ AAAA) record through Cloudflare. */
domainsRouter.post('/:id/a-record', ah(async (req, res) => {
  const { proxied, ttl } = await validate(
    yup.object({ proxied: yup.boolean().default(false), ttl: yup.number().integer().min(60).max(86400).default(3600) }),
    req.body,
  );
  const { state, token } = await needToken();
  const i = findOr404(state.items, String(req.params.id));
  const ip = await serverAddresses();
  if (!ip.ipv4) throw new HttpError(400, 'The server IP is unknown. Set CMS_SERVER_IPV4 on the server.');
  const out = await upsertARecord(token, state.items[i].host, { proxied, ttl, ipv4: ip.ipv4, ipv6: ip.ipv6 || undefined });
  state.items[i].zoneId = out.zone.id;
  await saveDomains(state);
  res.json({ zone: out.zone, results: out.results, proxied });
}));
