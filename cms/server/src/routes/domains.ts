import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getSettingsDoc } from '../models/Setting.js';
import {
  apexOf,
  assertNewHost,
  assertRedirectTarget,
  checkDomain,
  checkRecordContent,
  cloudflareRecords,
  cloudflareRecordsUnder,
  cloudflareToken,
  cloudflareZones,
  createCloudflareRecord,
  createDomainSchema,
  deleteCloudflareRecord,
  dnsProvider,
  dnsRecordSchema,
  domainSchemaHost,
  isBuiltInHost,
  loadDomains,
  newDomainId,
  parentChoices,
  publicDomains,
  recordName,
  saveDomains,
  serverAddresses,
  storeCloudflareToken,
  updateDomainSchema,
  upsertARecord,
  verifyCloudflareToken,
  zoneFor,
  type Domain,
  type DnsRecordInput,
} from '../lib/domains.js';
import { requireFeature } from '../lib/features.js';
import { CERT_NAME_RX, loadSsl, queueRenew, requestCheck, saveSslSettings, sslSettingsSchema, syncStatus } from '../lib/domainSync.js';

/** Domains & DNS. Mounted at /api/cms/domains behind requireFeature('domains'). */
export const domainsRouter = Router();
domainsRouter.use(requireAuth, requirePermission('settings'));

const checkLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many checks. Wait a minute.' } });

/**
 * The DNS records a host needs at its DNS provider. `name` is relative to the
 * registrable domain ("@" for the domain itself, "offers" for offers.print-fast.com);
 * `host` is the full name for providers that want it.
 */
async function requiredRecords(host: string) {
  const ip = await serverAddresses();
  const name = recordName(host);
  return [
    ...(ip.ipv4 ? [{ type: 'A', name, host, zone: apexOf(host), value: ip.ipv4, ttl: 3600 }] : []),
    ...(ip.ipv6 ? [{ type: 'AAAA', name, host, zone: apexOf(host), value: ip.ipv6, ttl: 3600 }] : []),
  ];
}

domainsRouter.get('/', ah(async (_req, res) => {
  const state = await loadDomains();
  const pub = publicDomains(state);
  const server = await serverAddresses();
  const records = Object.fromEntries(await Promise.all(state.items.map(async (d) => [d.id, await requiredRecords(d.host)] as const)));
  const builtInRecords = Object.fromEntries(await Promise.all(pub.builtIns.map(async (b) => [b.host, await requiredRecords(b.host)] as const)));
  const apexes = [...new Set([...state.items.map((d) => apexOf(d.host)), ...pub.builtIns.map((b) => apexOf(b.host))])];
  const providers = Object.fromEntries(await Promise.all(apexes.map(async (a) => [a, await dnsProvider(a)] as const)));
  res.json({ ...pub, server, records, builtInRecords, providers, sync: await syncStatus() });
}));

/** What the host agent last reported (Nginx/SSL per domain, certificates) and the SSL settings. */
domainsRouter.get('/status', ah(async (_req, res) => {
  res.json(await syncStatus());
}));

// --- SSL (before the /:id routes, which would otherwise match "ssl") ----------------
domainsRouter.put('/ssl', requireFeature('domains.ssl.schedule'), ah(async (req, res) => {
  const input = await validate(sslSettingsSchema, req.body);
  await saveSslSettings(input);
  res.json(await syncStatus());
}));

/** "Renew now": the agent force-renews this certificate at its next run (within a minute). */
domainsRouter.post('/ssl/renew', requireFeature('domains.ssl.renew'), ah(async (req, res) => {
  const { certName } = await validate(
    yup.object({ certName: yup.string().trim().required('Pick a certificate').matches(CERT_NAME_RX, 'Not a certificate name') }),
    req.body,
  );
  const status = await syncStatus();
  if (status.certificates.length && !status.certificates.some((c) => c.name === certName)) {
    throw new HttpError(404, `The server has no certificate called ${certName}.`);
  }
  await queueRenew(certName);
  res.json({ queued: certName, ...(await syncStatus()) });
}));

/** "Check now": a full certificate pass (certbot renew) at the agent's next run. */
domainsRouter.post('/ssl/check', requireFeature('domains.ssl.schedule'), ah(async (_req, res) => {
  await requestCheck();
  res.json(await syncStatus());
}));

domainsRouter.get('/ssl', ah(async (_req, res) => {
  res.json({ ssl: await loadSsl() });
}));

// --- Custom domains ------------------------------------------------------------------
const findOr404 = (items: Domain[], id: string) => {
  const i = items.findIndex((d) => d.id === id);
  if (i < 0) throw new HttpError(404, 'Domain not found');
  return i;
};

domainsRouter.post('/', ah(async (req, res) => {
  const input = await validate(createDomainSchema, req.body);
  const state = await loadDomains();
  const now = new Date().toISOString();
  const added: Domain[] = [];

  let host: string;
  let parent = '';
  if (input.kind === 'subdomain') {
    parent = input.parent;
    if (!parentChoices(state.items).includes(parent)) throw new HttpError(400, 'Pick a listed domain as the parent', { parent: 'Pick a listed domain' });
    host = `${input.label}.${parent}`;
    assertNewHost(state.items, host, 'label');
  } else {
    host = input.host;
    assertNewHost(state.items, host);
  }
  assertRedirectTarget(host, input.mode, input.redirectTo);
  if (state.items.length >= 100) throw new HttpError(400, 'Up to 100 domains');

  const base = {
    site: input.site as Domain['site'],
    managed: true as const,
    zoneId: '',
    createdAt: now,
    updatedAt: now,
  };
  added.push({
    ...base,
    id: newDomainId(),
    host,
    kind: input.kind as Domain['kind'],
    parent,
    mode: input.mode as Domain['mode'],
    redirectTo: input.mode === 'redirect' ? input.redirectTo : '',
    notes: input.notes,
  });
  if (input.kind === 'domain' && input.www && !host.startsWith('www.')) {
    const www = `www.${host}`;
    if (!isBuiltInHost(www) && !state.items.some((d) => d.host === www)) {
      added.push({
        ...base,
        id: newDomainId(),
        host: www,
        kind: 'subdomain',
        parent: host,
        mode: 'redirect',
        // www follows the domain: to it when it serves, to the same target when it redirects.
        redirectTo: input.mode === 'redirect' ? input.redirectTo : `https://${host}`,
        notes: `www alias of ${host}.`,
      });
    }
  }
  state.items.push(...added);
  await saveDomains(state, { changed: true });
  const records = Object.fromEntries(await Promise.all(added.map(async (d) => [d.id, await requiredRecords(d.host)] as const)));
  res.status(201).json({ item: added[0], items: added, records });
}));

domainsRouter.put('/:id', ah(async (req, res) => {
  const input = await validate(updateDomainSchema, req.body);
  const state = await loadDomains();
  const i = findOr404(state.items, String(req.params.id));
  const d = state.items[i];
  assertRedirectTarget(d.host, input.mode, input.redirectTo);
  state.items[i] = {
    ...d,
    site: input.site as Domain['site'],
    mode: input.mode as Domain['mode'],
    redirectTo: input.mode === 'redirect' ? input.redirectTo : '',
    notes: input.notes,
    updatedAt: new Date().toISOString(),
  };
  await saveDomains(state, { changed: true });
  res.json({ item: state.items[i], records: await requiredRecords(d.host) });
}));

domainsRouter.delete('/:id', ah(async (req, res) => {
  const state = await loadDomains();
  const i = findOr404(state.items, String(req.params.id));
  const host = state.items[i].host;
  const children = state.items.filter((d) => d.parent === host).map((d) => d.host);
  if (children.length) {
    throw new HttpError(409, `Remove its subdomains first: ${children.join(', ')}.`);
  }
  state.items.splice(i, 1);
  await saveDomains(state, { changed: true });
  res.json({ ok: true, removed: host });
}));

/** DNS (3 resolvers), HTTPS reachability, MX / TXT / SPF / DMARC. */
domainsRouter.post('/:id/check', checkLimiter, ah(async (req, res) => {
  const state = await loadDomains();
  const d = state.items[findOr404(state.items, String(req.params.id))];
  const s = await getSettingsDoc();
  const from = s.smtp?.fromEmail?.split('@')[1] ?? '';
  res.json({ check: await checkDomain(d.host, { smtpFromDomain: from || undefined }) });
}));

/** Check any host, listed or not (e.g. before adding it, or a built-in one). */
domainsRouter.post('/check', checkLimiter, ah(async (req, res) => {
  const { host } = await validate(yup.object({ host: domainSchemaHost }), req.body);
  res.json({ check: await checkDomain(host as string), records: await requiredRecords(host as string), provider: await dnsProvider(apexOf(host as string)) });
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

/** Zone + records of a domain, for the DNS records routes. */
async function cfZoneOf(id: string) {
  const { state, token } = await needToken();
  const i = findOr404(state.items, id);
  const d = state.items[i];
  const zone = await zoneFor(token, d.host);
  if (!zone) throw new HttpError(404, `None of the Cloudflare zones this token can see covers ${d.host}. Its DNS is managed elsewhere: add records there.`);
  if (state.items[i].zoneId !== zone.id) {
    state.items[i].zoneId = zone.id;
    await saveDomains(state);
  }
  return { token, d, zone };
}

/** Every Cloudflare record at or below the domain (the domain, www., _dmarc., …). */
domainsRouter.get('/:id/dns-records', ah(async (req, res) => {
  const { token, d, zone } = await cfZoneOf(String(req.params.id));
  res.json({ zone, host: d.host, records: await cloudflareRecordsUnder(token, zone.id, d.host) });
}));

domainsRouter.post('/:id/dns-records', ah(async (req, res) => {
  const input = (await validate(dnsRecordSchema, req.body)) as DnsRecordInput;
  checkRecordContent(input);
  const { token, d, zone } = await cfZoneOf(String(req.params.id));
  const record = await createCloudflareRecord(token, zone.id, d.host, input);
  res.status(201).json({ zone, record });
}));

domainsRouter.delete('/:id/dns-records/:recordId', ah(async (req, res) => {
  const recordId = String(req.params.recordId);
  if (!/^[a-f0-9]{16,64}$/i.test(recordId)) throw new HttpError(400, 'Not a record id');
  const { token, d, zone } = await cfZoneOf(String(req.params.id));
  res.json({ zone, deleted: await deleteCloudflareRecord(token, zone.id, d.host, recordId) });
}));
