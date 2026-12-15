import { Router } from 'express';
import { Post, serializePost } from '../models/Post.js';
import { ah, escapeRegex, HttpError, pageParams, str } from '../lib/http.js';
import { slugify } from '../lib/text.js';

// Read-only API for the server-rendered blog. Published + already-due posts only.
export const publicRouter = Router();

const live = () => ({ status: 'published', publishedAt: { $lte: new Date() } });

publicRouter.get('/posts', ah(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 50);
  const filter: Record<string, unknown> = live();
  const category = str(req.query.category);
  if (category) filter.categorySlugs = slugify(category);
  const tag = str(req.query.tag);
  if (tag) filter.tagSlugs = slugify(tag);
  const search = str(req.query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
    filter.$or = [{ title: rx }, { excerpt: rx }, { categories: rx }, { tags: rx }];
  }
  const [items, total] = await Promise.all([
    Post.find(filter).select('-content').sort({ featured: -1, publishedAt: -1 }).skip(skip).limit(limit),
    Post.countDocuments(filter),
  ]);
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ items: items.map((p) => serializePost(p, false)), total, page, limit });
}));

publicRouter.get('/posts/:slug', ah(async (req, res) => {
  const post = await Post.findOne({ ...live(), slug: String(req.params.slug).toLowerCase() });
  if (!post) throw new HttpError(404, 'Post not found');
  const related = await Post.find({
    ...live(),
    _id: { $ne: post._id },
    $or: [{ categorySlugs: { $in: post.categorySlugs } }, { tagSlugs: { $in: post.tagSlugs } }],
  })
    .select('-content')
    .sort({ publishedAt: -1 })
    .limit(3);
  // Top up with the latest posts when there aren't three related ones.
  if (related.length < 3) {
    const more = await Post.find({ ...live(), _id: { $nin: [post._id, ...related.map((r) => r._id)] } })
      .select('-content')
      .sort({ publishedAt: -1 })
      .limit(3 - related.length);
    related.push(...more);
  }
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ post: serializePost(post), related: related.map((p) => serializePost(p, false)) });
}));

publicRouter.get('/categories', ah(async (_req, res) => {
  const rows = await Post.aggregate<{ _id: string; count: number }>([
    { $match: live() },
    { $unwind: '$categories' },
    { $group: { _id: '$categories', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ items: rows.map((r) => ({ name: r._id, slug: slugify(r._id), count: r.count })) });
}));

publicRouter.get('/sitemap', ah(async (_req, res) => {
  const posts = await Post.find(live()).select('slug updatedAt').sort({ publishedAt: -1 });
  res.json({
    items: posts.map((p) => ({ slug: p.slug, updatedAt: (p as unknown as { updatedAt: Date }).updatedAt.toISOString() })),
  });
}));
