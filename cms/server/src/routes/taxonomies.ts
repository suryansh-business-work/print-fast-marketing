import { Router } from 'express';
import * as yup from 'yup';
import { Post } from '../models/Post.js';
import { postFields, Taxonomy, TAXONOMY_KINDS, type TaxonomyDoc, type TaxonomyKind } from '../models/Taxonomy.js';
import { ah, HttpError, validate } from '../lib/http.js';
import { slugify } from '../lib/text.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

// /api/cms/taxonomies/:kind — kind is "category" or "tag".
export const taxonomiesRouter = Router();
taxonomiesRouter.use(requireAuth, requirePermission('blogs'));

const kindOf = (v: string): TaxonomyKind => {
  if (!TAXONOMY_KINDS.includes(v as TaxonomyKind)) throw new HttpError(404, 'Unknown taxonomy');
  return v as TaxonomyKind;
};

const termSchema = yup.object({
  name: yup.string().trim().required('Name is required').max(60, 'Keep the name under 60 characters'),
  description: yup.string().trim().max(300, 'Keep the description under 300 characters').default(''),
});

/** Terms used on posts but never added here (older posts, imports) become managed terms. */
export async function adoptUnmanaged(kind: TaxonomyKind) {
  const names = ((await Post.distinct(postFields(kind).names)) as string[]).filter(Boolean);
  const ops = names
    .map((name) => ({ name, slug: slugify(name) }))
    .filter((t) => t.slug)
    .map((t) => ({
      updateOne: {
        filter: { kind, slug: t.slug },
        update: { $setOnInsert: { kind, name: t.name, slug: t.slug, description: '' } },
        upsert: true,
      },
    }));
  if (ops.length) await Taxonomy.bulkWrite(ops, { ordered: false }).catch(() => undefined);
}

async function counts(kind: TaxonomyKind) {
  const field = '$' + postFields(kind).slugs;
  const rows = await Post.aggregate<{ _id: string; total: number; published: number }>([
    { $unwind: field },
    {
      $group: {
        _id: field,
        total: { $sum: 1 },
        published: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, r]));
}

const serialize = (t: TaxonomyDoc, c?: { total: number; published: number }) => ({
  id: String(t._id),
  kind: t.kind,
  name: t.name,
  slug: t.slug,
  description: t.description,
  postCount: c?.total ?? 0,
  publishedCount: c?.published ?? 0,
});

/** Rewrite one term on every post: rename (to = new name) or remove (to = null). */
async function rewritePosts(kind: TaxonomyKind, fromSlug: string, to: string | null) {
  const { names, slugs } = postFields(kind);
  const posts = await Post.find({ [slugs]: fromSlug });
  for (const post of posts) {
    const current = (post.get(names) as string[]) ?? [];
    const next = current.flatMap((n) => (slugify(n) === fromSlug ? (to ? [to] : []) : [n]));
    post.set(names, [...new Map(next.map((n) => [slugify(n), n])).values()]);
    await post.save();
  }
  return posts.length;
}

const noun = (kind: TaxonomyKind) => kind;

taxonomiesRouter.get('/:kind', ah(async (req, res) => {
  const kind = kindOf(String(req.params.kind));
  await adoptUnmanaged(kind);
  const [terms, c] = await Promise.all([
    Taxonomy.find({ kind }).collation({ locale: 'en' }).sort({ name: 1 }),
    counts(kind),
  ]);
  res.json({ items: terms.map((t) => serialize(t, c.get(t.slug))) });
}));

taxonomiesRouter.post('/:kind', ah(async (req, res) => {
  const kind = kindOf(String(req.params.kind));
  const input = await validate(termSchema, req.body);
  const slug = slugify(input.name);
  if (!slug) throw new HttpError(400, 'Use letters or numbers in the name', { name: 'Use letters or numbers' });
  if (await Taxonomy.exists({ kind, slug })) {
    throw new HttpError(409, `That ${noun(kind)} already exists`, { name: `That ${noun(kind)} already exists` });
  }
  const term = await Taxonomy.create({ kind, slug, name: input.name, description: input.description });
  res.status(201).json({ item: serialize(term) });
}));

taxonomiesRouter.put('/:kind/:id', ah(async (req, res) => {
  const kind = kindOf(String(req.params.kind));
  const term = await Taxonomy.findOne({ _id: String(req.params.id), kind }).catch(() => null);
  if (!term) throw new HttpError(404, `That ${noun(kind)} no longer exists`);
  const input = await validate(termSchema, req.body);
  const slug = slugify(input.name);
  if (!slug) throw new HttpError(400, 'Use letters or numbers in the name', { name: 'Use letters or numbers' });
  if (slug !== term.slug && (await Taxonomy.exists({ kind, slug }))) {
    throw new HttpError(409, `Another ${noun(kind)} already uses that name`, { name: `Another ${noun(kind)} already uses that name` });
  }
  const renamed = input.name !== term.name;
  const oldSlug = term.slug;
  term.set({ name: input.name, slug, description: input.description });
  await term.save();
  const updatedPosts = renamed ? await rewritePosts(kind, oldSlug, input.name) : 0;
  const c = await counts(kind);
  res.json({ item: serialize(term, c.get(term.slug)), updatedPosts });
}));

taxonomiesRouter.delete('/:kind/:id', ah(async (req, res) => {
  const kind = kindOf(String(req.params.kind));
  const term = await Taxonomy.findOne({ _id: String(req.params.id), kind }).catch(() => null);
  if (!term) throw new HttpError(404, `That ${noun(kind)} no longer exists`);
  const updatedPosts = await rewritePosts(kind, term.slug, null);
  await term.deleteOne();
  res.json({ ok: true, updatedPosts });
}));
