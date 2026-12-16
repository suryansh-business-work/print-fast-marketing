import crypto from 'node:crypto';
import { pickSeo } from '../lib/seoSchema.js';
import { Router } from 'express';
import * as yup from 'yup';
import { Page, serializePage, type PageDoc } from '../models/Page.js';
import { ah, escapeRegex, HttpError, pageParams, str, validate } from '../lib/http.js';
import { cleanSections, pageSchema, SECTION_TYPES, SITES, PAGE_PATH, type PageInput, type SiteKey } from '../lib/pageSchema.js';
import { renderCanvas } from '../lib/renderPage.js';
import { findSitePage, sitePages } from '../lib/sitePages.js';
import { fetchOriginal, importFromHtml } from '../lib/siteShell.js';
import { refreshPageIndex } from '../lib/pageIndex.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { requireFeature } from '../lib/features.js';
import { deleteRevisions, PAGE_SNAPSHOT_KEYS, pick, recordRevision } from '../lib/revisions.js';
import { Revision, serializeRevision } from '../models/Revision.js';

export const pagesRouter = Router();
pagesRouter.use(requireAuth, requirePermission('pages'));

const newSectionId = () => crypto.randomBytes(5).toString('hex');
const host = (site: string) => (site === 'shop' ? 'shop.print-fast.com' : 'print-fast.com');

async function assertSlugFree(site: string, slug: string, opts: { exceptId?: string; imported?: boolean } = {}) {
  const clash = await Page.findOne({ site, slug, ...(opts.exceptId ? { _id: { $ne: opts.exceptId } } : {}) }).select('_id');
  if (clash) throw new HttpError(409, 'Another page already uses this URL', { slug: 'Already used by another page' });
  // A built-in page at the same address may only be replaced through "Edit" (import).
  if (!opts.imported && (await findSitePage(site, slug))) {
    throw new HttpError(409, `${host(site)} already has a built-in page here`, {
      slug: 'A built-in page uses this URL. Open it from “Built-in pages” to edit it instead.',
    });
  }
}

async function findPage(id: string) {
  const page = await Page.findById(id).catch(() => null);
  if (!page) throw new HttpError(404, 'Page not found');
  return page;
}

pagesRouter.get('/', ah(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query);
  const filter: Record<string, unknown> = {};
  const search = str(req.query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: rx }, { slug: rx }];
  }
  const status = str(req.query.status);
  if (status === 'draft' || status === 'published') filter.status = status;
  const site = str(req.query.site);
  if ((SITES as readonly string[]).includes(site)) filter.site = site;
  const [items, total] = await Promise.all([
    Page.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit),
    Page.countDocuments(filter),
  ]);
  res.json({ items: items.map((p) => serializePage(p, false)), total, page, limit });
}));

/** The hand-built pages on both sites, with the CMS copy's id when one was imported. */
pagesRouter.get('/site-pages', ah(async (req, res) => {
  const { pages, errors } = await sitePages(req.query.refresh === '1');
  const imported = await Page.find({ source: { $ne: null } }).select('site slug status').lean();
  const byPath = new Map(imported.map((p) => [`${p.site}:${p.slug ? `/${p.slug}/` : '/'}`, p]));
  res.json({
    items: pages.map((p) => {
      const copy = byPath.get(`${p.site}:${p.path.endsWith('/') ? p.path : `${p.path}/`}`);
      return { ...p, pageId: copy ? String(copy._id) : null, pageStatus: copy?.status ?? null };
    }),
    errors,
  });
}));

const importSchema = yup.object({
  site: yup.string().oneOf([...SITES]).required('Pick a website'),
  path: yup.string().trim().required('Pick a page').max(300),
});

/** Copy a built-in page into the builder (draft). Publishing the copy replaces the original. */
pagesRouter.post('/import', requireFeature('pages.builtIn'), ah(async (req, res) => {
  const { site, path } = await validate(importSchema, req.body);
  const slug = path.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (slug && !PAGE_PATH.test(slug)) throw new HttpError(400, 'This page cannot be edited in the CMS');
  const existing = await Page.findOne({ site, slug });
  if (existing) {
    if (existing.source) return res.json({ page: serializePage(existing), existing: true });
    throw new HttpError(409, 'A CMS page already uses this address. Delete it first to import the built-in page.');
  }
  if (!(await findSitePage(site, slug))) throw new HttpError(404, 'That page is not on the website’s sitemap');
  const html = await fetchOriginal(site, slug ? `/${slug}/` : '/', true);
  if (!html) throw new HttpError(502, 'Could not load the page from the website. Try again in a minute.');
  let data;
  try {
    data = importFromHtml(html, newSectionId);
  } catch (err) {
    throw new HttpError(422, err instanceof Error ? err.message : 'This page could not be imported');
  }
  const page = await Page.create({
    ...data,
    // Locked blocks are kept verbatim (and later served from the live original);
    // editable ones go through the same cleaning as every save.
    sections: data.sections.map((s) => (s.locked ? s : cleanSections([s])[0])),
    site,
    slug,
    status: 'draft',
    source: { path: slug ? `/${slug}/` : '/', importedAt: new Date() },
    createdBy: req.admin!._id,
    updatedBy: req.admin!._id,
  });
  await recordRevision({ entity: 'page', id: page._id, before: null, after: snapshotOf(page), req, editor: 'import' });
  res.status(201).json({ page: serializePage(page) });
}));

// ---------------------------------------------------------------------------
// JSON export / import. The file is the page as the API returns it, wrapped
// with a format marker so the import can tell what it is reading.
// ---------------------------------------------------------------------------
export const PAGE_EXPORT_FORMAT = 'printfast-cms-page';

pagesRouter.get('/:id/export', requireFeature('pages.importExport'), ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  const body = {
    format: PAGE_EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    page: pick(serializePage(page) as unknown as Record<string, unknown>, PAGE_SNAPSHOT_KEYS),
  };
  const name = `page-${page.site}-${page.slug.replace(/\//g, '_') || 'home'}.json`;
  res.set('Content-Disposition', `attachment; filename="${name}"`).type('application/json').send(JSON.stringify(body, null, 2));
}));

const importJsonSchema = yup.object({
  /** The exported file's JSON (or just its "page" object). */
  data: yup.mixed().required('Choose a JSON file'),
  /** Replace this page's content instead of creating a new page. */
  targetId: yup.string().trim().default(''),
  /** For a new page: publish right away (default: draft). */
  publish: yup.boolean().default(false),
});

pagesRouter.post('/import-json', requireFeature('pages.importExport'), ah(async (req, res) => {
  const { data, targetId, publish } = await validate(importJsonSchema, req.body);
  const raw = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (raw.format && raw.format !== PAGE_EXPORT_FORMAT) throw new HttpError(400, 'This file is not a PrintFast page export');
  const incoming = (raw.page && typeof raw.page === 'object' ? raw.page : raw) as Record<string, unknown>;
  if (!Array.isArray(incoming.sections)) throw new HttpError(400, 'The file has no sections list');
  // Fresh section ids keep imported copies independent; locked sections only work at their original address.
  const sections = (incoming.sections as Array<Record<string, unknown>>)
    .filter((s) => !(s.type === 'html' && s.locked))
    .map((s) => ({ ...s, id: typeof s.id === 'string' && s.id ? s.id : newSectionId() }));

  if (targetId) {
    const page = await findPage(targetId);
    const before = snapshotOf(page);
    const locked = (page.sections as Array<Record<string, unknown>>).filter((s) => s.type === 'html' && s.locked);
    const input = await validate(pageSchema, {
      ...pick(serializePage(page) as unknown as Record<string, unknown>, PAGE_SNAPSHOT_KEYS),
      ...pick(incoming, ['title', 'seoTitle', 'seoDescription', 'ogImage', 'noindex', 'seoKeywords', 'canonical', 'ogTitle', 'ogDescription', 'nofollow', 'schemaJson']),
      // The page keeps its own address and status; interactive blocks it already had stay.
      site: page.site,
      slug: page.slug,
      status: page.status,
      sections: [...sections, ...locked],
    });
    page.set({ ...toDoc(input, page.sections as unknown[]), updatedBy: req.admin!._id });
    await page.save();
    await refreshPageIndex();
    await recordRevision({ entity: 'page', id: page._id, before, after: snapshotOf(page), req, editor: 'json-import' });
    return res.json({ page: serializePage(page) });
  }

  const site = (SITES as readonly string[]).includes(String(incoming.site)) ? String(incoming.site) : 'main';
  let slug = String(incoming.slug ?? '').trim().toLowerCase();
  const base = slug || 'imported-page';
  for (let i = 1; !slug || (await Page.exists({ site, slug })) || (await findSitePage(site, slug)); i++) slug = i === 1 ? `${base}-import` : `${base}-import-${i}`;
  const input = await validate(pageSchema, {
    ...pick(incoming, PAGE_SNAPSHOT_KEYS),
    site,
    slug,
    status: publish ? 'published' : 'draft',
    sections,
  });
  const page = await Page.create({ ...toDoc(input), source: null, createdBy: req.admin!._id, updatedBy: req.admin!._id });
  await refreshPageIndex();
  await recordRevision({ entity: 'page', id: page._id, before: null, after: snapshotOf(page), req, editor: 'json-import' });
  res.status(201).json({ page: serializePage(page) });
}));

// ---------------------------------------------------------------------------
// Revisions: the newest 20 versions of a page, who saved them and how.
// ---------------------------------------------------------------------------
pagesRouter.get('/:id/revisions', requireFeature('pages.revisions'), ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  const items = await Revision.find({ entity: 'page', entityId: page._id }).sort({ version: -1 }).select('-snapshot');
  res.json({ items: items.map((r) => serializeRevision(r)) });
}));

pagesRouter.get('/:id/revisions/:rev', requireFeature('pages.revisions'), ah(async (req, res) => {
  const rev = await Revision.findOne({ _id: String(req.params.rev), entity: 'page', entityId: String(req.params.id) }).catch(() => null);
  if (!rev) throw new HttpError(404, 'Revision not found');
  res.json({ revision: serializeRevision(rev, true) });
}));

pagesRouter.post('/:id/revisions/:rev/restore', requireFeature('pages.revisions'), ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  const rev = await Revision.findOne({ _id: String(req.params.rev), entity: 'page', entityId: page._id }).catch(() => null);
  if (!rev) throw new HttpError(404, 'Revision not found');
  const before = snapshotOf(page);
  const snap = rev.snapshot as Record<string, unknown>;
  const input = await validate(pageSchema, {
    ...pick(snap, PAGE_SNAPSHOT_KEYS),
    // Restoring brings back content, not the address or whether the page is live.
    site: page.site,
    slug: page.slug,
    status: page.status,
  });
  page.set({ ...toDoc(input, page.sections as unknown[]), updatedBy: req.admin!._id });
  await page.save();
  await refreshPageIndex();
  await recordRevision({ entity: 'page', id: page._id, before, after: snapshotOf(page), req, editor: 'restore' });
  res.json({ page: serializePage(page), restoredVersion: rev.version });
}));

// ---------------------------------------------------------------------------
// Live editor (GrapesJS) canvas. Each section rendered on its own with
// data-pf-field markers (see renderCanvas); /render does the same for unsaved
// sections sent by the editor, e.g. after a layout option changed.
// ---------------------------------------------------------------------------
const requestOrigin = (req: import('express').Request) => `${req.protocol}://${req.get('host')}`;
/** The shell the page is shown in: its own built-in page when imported, else the site's home page (as renderPage does). */
const canvasShell = (page: PageDoc) => ({ site: page.site as SiteKey, path: page.source?.path || '/' });

const ITEM_TYPES = new Set(['cards', 'stats', 'faq', 'gallery']);
/** Unsaved sections from the editor: schema defaults filled in and HTML cleaned, so the renderer never trips. */
function canvasSections(raw: unknown, previous: unknown[]): Array<Record<string, unknown> & { id: string; type: string }> {
  if (!Array.isArray(raw)) throw new HttpError(400, 'Send the sections to render');
  if (raw.length > 80) throw new HttpError(400, 'Too many sections');
  const known = raw.filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as { type?: unknown }).type === 'string' && (SECTION_TYPES as readonly string[]).includes(String((s as { type: string }).type)));
  const cast = known.map((s) => {
    let out: Record<string, unknown> = s;
    try {
      out = (pageSchema.cast({ title: 'x', sections: [s] }, { assert: false }) as { sections: Record<string, unknown>[] }).sections[0] ?? s;
    } catch {
      /* keep the raw section; the fixes below still apply */
    }
    out = { ...out, id: String(out.id ?? '').slice(0, 40) || newSectionId() };
    if (ITEM_TYPES.has(String(out.type)) && !Array.isArray(out.items)) out.items = [];
    return out;
  });
  return cleanSections(cast, previous) as Array<Record<string, unknown> & { id: string; type: string }>;
}

pagesRouter.get('/:id/canvas', requireFeature('pages.liveEditor'), ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  const sections = (serializePage(page).sections ?? []) as Array<Record<string, unknown> & { id: string; type: string }>;
  res.set('Cache-Control', 'no-store').json(await renderCanvas(sections, { cmsOrigin: requestOrigin(req), shell: canvasShell(page) }));
}));

const canvasRenderSchema = yup.object({
  sections: yup.array().required('Send the sections to render'),
  /** The section rendered as the page's big h1 hero; omitted = the first section if it is a visible hero. */
  firstHeroId: yup.string().nullable().default(undefined),
});

pagesRouter.post('/:id/canvas/render', requireFeature('pages.liveEditor'), ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  const body = await validate(canvasRenderSchema, req.body);
  const sections = canvasSections(body.sections, page.sections as unknown[]);
  res.set('Cache-Control', 'no-store').json(
    await renderCanvas(sections, { cmsOrigin: requestOrigin(req), shell: canvasShell(page), ...(body.firstHeroId !== undefined ? { firstHeroId: body.firstHeroId } : {}) }),
  );
}));

pagesRouter.get('/:id', ah(async (req, res) => {
  res.json({ page: serializePage(await findPage(String(req.params.id))) });
}));

const toDoc = (input: PageInput, previous: unknown[] = []) => ({ ...input, sections: cleanSections(input.sections, previous) });

/** What a revision stores: the page fields restore can put back. */
const snapshotOf = (page: PageDoc) => pick(serializePage(page) as unknown as Record<string, unknown>, PAGE_SNAPSHOT_KEYS);

pagesRouter.post('/', requireFeature('pages.create'), ah(async (req, res) => {
  const input = await validate(pageSchema, req.body);
  await assertSlugFree(input.site, input.slug);
  const page = await Page.create({ ...toDoc(input), source: null, createdBy: req.admin!._id, updatedBy: req.admin!._id });
  await refreshPageIndex();
  await recordRevision({ entity: 'page', id: page._id, before: null, after: snapshotOf(page), req });
  res.status(201).json({ page: serializePage(page) });
}));

pagesRouter.put('/:id', ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  const input = await validate(pageSchema, req.body);
  // An imported page stays at the address of the page it replaces.
  if (page.source) {
    input.site = page.site as PageInput['site'];
    input.slug = page.slug;
  } else {
    await assertSlugFree(input.site, input.slug, { exceptId: String(page._id) });
  }
  const before = snapshotOf(page);
  page.set({ ...toDoc(input, page.sections as unknown[]), updatedBy: req.admin!._id });
  if (input.status === 'draft') page.publishedAt = null;
  await page.save();
  await refreshPageIndex();
  await recordRevision({ entity: 'page', id: page._id, before, after: snapshotOf(page), req });
  res.json({ page: serializePage(page) });
}));

pagesRouter.post('/:id/duplicate', requireFeature('pages.create'), ah(async (req, res) => {
  const src: PageDoc = await findPage(String(req.params.id));
  const base = src.slug || 'home';
  let slug = `${base}-copy`;
  for (let i = 2; await Page.exists({ site: src.site, slug }); i++) slug = `${base}-copy-${i}`;
  const page = await Page.create({
    title: `${src.title} (copy)`,
    site: src.site,
    slug,
    status: 'draft',
    ...pickSeo(src.toObject() as Record<string, unknown>),
    // A copy is a new page: interactive blocks only work on the original's address.
    sections: (src.sections as Array<Record<string, unknown>>).filter((s) => !s.locked).map((s) => ({ ...s, id: newSectionId() })),
    source: null,
    createdBy: req.admin!._id,
    updatedBy: req.admin!._id,
  });
  await recordRevision({ entity: 'page', id: page._id, before: null, after: snapshotOf(page), req });
  res.status(201).json({ page: serializePage(page) });
}));

pagesRouter.delete('/:id', requireFeature('pages.delete'), ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  await page.deleteOne();
  await deleteRevisions('page', page._id);
  await refreshPageIndex();
  res.json({ ok: true });
}));
