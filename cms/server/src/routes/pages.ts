import crypto from 'node:crypto';
import { Router } from 'express';
import * as yup from 'yup';
import { Page, serializePage, type PageDoc } from '../models/Page.js';
import { ah, escapeRegex, HttpError, pageParams, str, validate } from '../lib/http.js';
import { cleanSections, pageSchema, SITES, PAGE_PATH, type PageInput } from '../lib/pageSchema.js';
import { findSitePage, sitePages } from '../lib/sitePages.js';
import { fetchOriginal, importFromHtml } from '../lib/siteShell.js';
import { refreshPageIndex } from '../lib/pageIndex.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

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
pagesRouter.post('/import', ah(async (req, res) => {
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
  res.status(201).json({ page: serializePage(page) });
}));

pagesRouter.get('/:id', ah(async (req, res) => {
  res.json({ page: serializePage(await findPage(String(req.params.id))) });
}));

const toDoc = (input: PageInput, previous: unknown[] = []) => ({ ...input, sections: cleanSections(input.sections, previous) });

pagesRouter.post('/', ah(async (req, res) => {
  const input = await validate(pageSchema, req.body);
  await assertSlugFree(input.site, input.slug);
  const page = await Page.create({ ...toDoc(input), source: null, createdBy: req.admin!._id, updatedBy: req.admin!._id });
  await refreshPageIndex();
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
  page.set({ ...toDoc(input, page.sections as unknown[]), updatedBy: req.admin!._id });
  if (input.status === 'draft') page.publishedAt = null;
  await page.save();
  await refreshPageIndex();
  res.json({ page: serializePage(page) });
}));

pagesRouter.post('/:id/duplicate', ah(async (req, res) => {
  const src: PageDoc = await findPage(String(req.params.id));
  const base = src.slug || 'home';
  let slug = `${base}-copy`;
  for (let i = 2; await Page.exists({ site: src.site, slug }); i++) slug = `${base}-copy-${i}`;
  const page = await Page.create({
    title: `${src.title} (copy)`,
    site: src.site,
    slug,
    status: 'draft',
    seoTitle: src.seoTitle,
    seoDescription: src.seoDescription,
    ogImage: src.ogImage,
    noindex: src.noindex,
    // A copy is a new page: interactive blocks only work on the original's address.
    sections: (src.sections as Array<Record<string, unknown>>).filter((s) => !s.locked).map((s) => ({ ...s, id: newSectionId() })),
    source: null,
    createdBy: req.admin!._id,
    updatedBy: req.admin!._id,
  });
  res.status(201).json({ page: serializePage(page) });
}));

pagesRouter.delete('/:id', ah(async (req, res) => {
  const page = await findPage(String(req.params.id));
  await page.deleteOne();
  await refreshPageIndex();
  res.json({ ok: true });
}));
