import { Router } from 'express';
import mongoose from 'mongoose';
import * as yup from 'yup';
import { Author, serializeAuthor } from '../models/Author.js';
import { Post } from '../models/Post.js';
import { ah, HttpError, validate } from '../lib/http.js';
import { slugify } from '../lib/text.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

// /api/cms/authors — blog authors (a post can list several).
export const authorsRouter = Router();
authorsRouter.use(requireAuth, requirePermission('blogs'));

const url = (label: string) =>
  yup
    .string()
    .trim()
    .max(300)
    .default('')
    .test('url', `${label}: use a full https:// link`, (v) => !v || /^https?:\/\/\S+$/i.test(v));

export const authorSchema = yup.object({
  name: yup.string().trim().required('Name is required').max(80, 'Keep the name under 80 characters'),
  slug: yup
    .string()
    .trim()
    .lowercase()
    .default('')
    .max(80)
    .test('slug', 'Use lowercase letters, numbers and single hyphens', (v) => !v || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)),
  role: yup.string().trim().max(80, 'Keep the role under 80 characters').default(''),
  bio: yup.string().trim().max(1000, 'Keep the bio under 1000 characters').default(''),
  avatar: yup
    .string()
    .trim()
    .max(1000)
    .default('')
    .test('avatar', 'Upload a photo or use a full https:// link', (v) => !v || /^(\/(?!\/)|https?:\/\/)/.test(v)),
  email: yup.string().trim().lowercase().email('Enter a valid e-mail').max(200).default(''),
  website: url('Website'),
  social: yup
    .object({ linkedin: url('LinkedIn'), twitter: url('X / Twitter'), facebook: url('Facebook'), instagram: url('Instagram') })
    .default({}),
});

async function counts() {
  const rows = await Post.aggregate<{ _id: mongoose.Types.ObjectId; total: number; published: number }>([
    { $unwind: '$authors' },
    { $group: { _id: '$authors', total: { $sum: 1 }, published: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

async function findAuthor(id: string) {
  const a = mongoose.isValidObjectId(id) ? await Author.findById(id) : null;
  if (!a) throw new HttpError(404, 'That author no longer exists');
  return a;
}

async function freeSlug(wanted: string, exceptId?: mongoose.Types.ObjectId) {
  const clash = await Author.findOne({ slug: wanted, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  if (clash) throw new HttpError(409, 'Another author already uses this name or URL', { slug: 'Already used by another author' });
}

/** Keep post.authorName (RSS, older clients) in step after a rename. */
async function refreshAuthorNames(authorId: mongoose.Types.ObjectId) {
  const posts = await Post.find({ authors: authorId });
  for (const p of posts) {
    p.authorName = ((p.authors ?? []) as unknown as Array<{ name?: string }>).map((a) => a?.name).filter(Boolean).join(', ');
    await p.save();
  }
}

authorsRouter.get('/', ah(async (_req, res) => {
  const [authors, c] = await Promise.all([Author.find().collation({ locale: 'en' }).sort({ name: 1 }), counts()]);
  res.json({ items: authors.map((a) => serializeAuthor(a, c.get(String(a._id)) ?? { total: 0, published: 0 })) });
}));

authorsRouter.get('/:id', ah(async (req, res) => {
  const a = await findAuthor(String(req.params.id));
  res.json({ author: serializeAuthor(a, (await counts()).get(String(a._id)) ?? { total: 0, published: 0 }) });
}));

authorsRouter.post('/', ah(async (req, res) => {
  const input = await validate(authorSchema, req.body);
  const slug = input.slug || slugify(input.name);
  if (!slug) throw new HttpError(400, 'Use letters or numbers in the name', { name: 'Use letters or numbers' });
  await freeSlug(slug);
  const a = await Author.create({ ...input, slug });
  res.status(201).json({ author: serializeAuthor(a, { total: 0, published: 0 }) });
}));

authorsRouter.put('/:id', ah(async (req, res) => {
  const a = await findAuthor(String(req.params.id));
  const input = await validate(authorSchema, req.body);
  const slug = input.slug || slugify(input.name);
  if (!slug) throw new HttpError(400, 'Use letters or numbers in the name', { name: 'Use letters or numbers' });
  await freeSlug(slug, a._id);
  const renamed = a.name !== input.name;
  a.set({ ...input, slug });
  await a.save();
  if (renamed) await refreshAuthorNames(a._id);
  res.json({ author: serializeAuthor(a, (await counts()).get(String(a._id)) ?? { total: 0, published: 0 }) });
}));

/** Removes the author from their posts (posts keep any other authors). */
authorsRouter.delete('/:id', ah(async (req, res) => {
  const a = await findAuthor(String(req.params.id));
  const affected = await Post.find({ authors: a._id }).select('_id').lean();
  await Post.updateMany({ authors: a._id }, { $pull: { authors: a._id } });
  await a.deleteOne();
  for (const p of affected) {
    const post = await Post.findById(p._id);
    if (!post) continue;
    post.authorName = ((post.authors ?? []) as unknown as Array<{ name?: string }>).map((x) => x?.name).filter(Boolean).join(', ');
    await post.save();
  }
  res.json({ ok: true, updatedPosts: affected.length });
}));
