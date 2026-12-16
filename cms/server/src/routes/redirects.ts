import { Router } from 'express';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { config } from '../config.js';
import { SITES, type SiteKey } from '../lib/pageSchema.js';
import {
  checkRedirects,
  loadRedirects,
  MAX_REDIRECTS,
  newRedirectId,
  normalizeFrom,
  parseCsv,
  redirectSchema,
  redirectsToCsv,
  saveRedirects,
  traceRedirects,
  type Redirect,
} from '../lib/redirects.js';

/** Mounted at /api/cms/redirects behind requireFeature('redirects'). */
export const redirectsRouter = Router();
redirectsRouter.use(requireAuth, requirePermission('settings'));

const now = () => new Date().toISOString();

/** Same "from" on an overlapping site = duplicate. */
const clash = (list: Redirect[], r: Pick<Redirect, 'from' | 'site'>, exceptId?: string) =>
  list.find((x) => x.id !== exceptId && x.from === r.from && (x.site === r.site || x.site === 'all' || r.site === 'all'));

async function commit(list: Redirect[]) {
  const { errors, warnings } = checkRedirects(list);
  if (errors.length) throw new HttpError(400, errors[0], { to: errors[0] });
  await saveRedirects(list);
  return warnings;
}

redirectsRouter.get('/', ah(async (_req, res) => {
  const items = await loadRedirects();
  res.json({ items, warnings: checkRedirects(items).warnings, max: MAX_REDIRECTS });
}));

redirectsRouter.post('/', ah(async (req, res) => {
  const input = await validate(redirectSchema, req.body);
  const list = [...(await loadRedirects())];
  if (list.length >= MAX_REDIRECTS) throw new HttpError(400, `Up to ${MAX_REDIRECTS} redirects`);
  if (clash(list, input as Redirect)) throw new HttpError(409, 'This address already redirects', { from: 'Already redirected — edit the existing rule' });
  const item: Redirect = { ...(input as Omit<Redirect, 'id'>), id: newRedirectId(), hits: 0, lastHitAt: null, createdAt: now(), updatedAt: now() } as Redirect;
  const warnings = await commit([...list, item]);
  res.status(201).json({ item, warnings });
}));

redirectsRouter.put('/:id', ah(async (req, res) => {
  const list = [...(await loadRedirects())];
  const i = list.findIndex((r) => r.id === req.params.id);
  if (i < 0) throw new HttpError(404, 'Redirect not found');
  const input = await validate(redirectSchema, req.body);
  if (clash(list, input as Redirect, list[i].id)) throw new HttpError(409, 'This address already redirects', { from: 'Already redirected by another rule' });
  list[i] = { ...list[i], ...(input as Partial<Redirect>), updatedAt: now() };
  const warnings = await commit(list);
  res.json({ item: list[i], warnings });
}));

redirectsRouter.delete('/:id', ah(async (req, res) => {
  const list = await loadRedirects();
  const next = list.filter((r) => r.id !== req.params.id);
  if (next.length === list.length) throw new HttpError(404, 'Redirect not found');
  await saveRedirects(next);
  res.json({ ok: true });
}));

/** Where a URL ends up: { matched, hops[], loop, final }. */
redirectsRouter.post('/test', ah(async (req, res) => {
  const { url, site } = await validate(
    yup.object({ url: yup.string().trim().required('Enter an address to test').max(1000), site: yup.string().oneOf([...SITES]).default('main') }),
    req.body,
  );
  let path = url;
  let testSite = site as SiteKey;
  if (/^https?:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      path = u.pathname;
      const shopHost = new URL(config.siteOrigins.shop).hostname;
      testSite = u.hostname === shopHost ? 'shop' : 'main';
    } catch {
      throw new HttpError(400, 'Enter a valid address', { url: 'Enter a valid address' });
    }
  }
  if (!path.startsWith('/')) path = `/${path}`;
  await loadRedirects();
  const t = traceRedirects(testSite, path.split(/[?#]/)[0]);
  res.json({ site: testSite, path, matched: t.hops.length > 0, ...t });
}));

redirectsRouter.get('/export', ah(async (_req, res) => {
  const csv = redirectsToCsv(await loadRedirects());
  res.set('Content-Disposition', `attachment; filename="redirects-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.type('text/csv; charset=utf-8').send(csv);
}));

/** CSV with a header row: from,to[,type,site,enabled,note]. mode: merge (update same "from") or replace. */
redirectsRouter.post('/import', ah(async (req, res) => {
  const { csv, mode } = await validate(
    yup.object({
      csv: yup.string().required('Choose a CSV file').max(2_000_000, 'The file is too large'),
      mode: yup.string().oneOf(['merge', 'replace']).default('merge'),
    }),
    req.body,
  );
  const rows = parseCsv(csv);
  if (!rows.length) throw new HttpError(400, 'The file is empty');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader = header.includes('from') && header.includes('to');
  const col = (name: string, fallback: number) => (hasHeader ? header.indexOf(name) : fallback);
  const idx = { from: col('from', 0), to: col('to', 1), type: col('type', 2), site: col('site', 3), enabled: col('enabled', 4), note: col('note', 5) };
  const body = hasHeader ? rows.slice(1) : rows;

  const list: Redirect[] = mode === 'replace' ? [] : [...(await loadRedirects())];
  const errors: Array<{ row: number; error: string }> = [];
  let added = 0;
  let updated = 0;
  for (const [n, row] of body.entries()) {
    const cell = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    const raw = {
      from: cell(idx.from),
      to: cell(idx.to),
      type: cell(idx.type) ? Number(cell(idx.type)) : 301,
      site: cell(idx.site) || 'all',
      enabled: cell(idx.enabled) ? !/^(false|0|no|off)$/i.test(cell(idx.enabled)) : true,
      note: cell(idx.note),
    };
    try {
      const input = await validate(redirectSchema, raw);
      const existing = list.findIndex((r) => r.from === normalizeFrom(input.from) && r.site === input.site);
      if (existing >= 0) {
        list[existing] = { ...list[existing], ...(input as Partial<Redirect>), updatedAt: now() };
        updated++;
      } else {
        if (list.length >= MAX_REDIRECTS) throw new Error(`Up to ${MAX_REDIRECTS} redirects`);
        list.push({ ...(input as Omit<Redirect, 'id'>), id: newRedirectId(), hits: 0, lastHitAt: null, createdAt: now(), updatedAt: now() } as Redirect);
        added++;
      }
    } catch (err) {
      errors.push({ row: n + (hasHeader ? 2 : 1), error: err instanceof Error ? err.message : String(err) });
    }
  }
  const { errors: loops, warnings } = checkRedirects(list);
  if (loops.length) throw new HttpError(400, `Not imported: ${loops[0]}`);
  await saveRedirects(list);
  res.json({ added, updated, skipped: errors.length, errors: errors.slice(0, 100), warnings, total: list.length });
}));

