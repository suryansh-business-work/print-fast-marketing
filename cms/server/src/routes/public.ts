import { Router } from 'express';
import { Post, serializePost } from '../models/Post.js';
import { Page, pagePath } from '../models/Page.js';
import { Taxonomy } from '../models/Taxonomy.js';
import { Author, authorCard } from '../models/Author.js';
import { ah, escapeRegex, HttpError, pageParams, str } from '../lib/http.js';
import { slugify } from '../lib/text.js';
import { trackingScript } from '../lib/seo.js';

// Read-only API for the server-rendered blog. Published + already-due posts only.
export const publicRouter = Router();

// Settings → Tracking & pixels as one consent-gated script, loaded by the shared Header and
// Footer of both sites so every page gets the tags and custom snippets (lib/seo.ts trackingScript).
publicRouter.get('/tracking.js', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.type('application/javascript').send(trackingScript());
});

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
    filter.$or = [{ title: rx }, { excerpt: rx }, { categories: rx }, { tags: rx }, { authorName: rx }, { content: rx }];
  }
  const author = str(req.query.author);
  if (author) {
    const a = await Author.findOne({ slug: slugify(author) }).select('_id').lean();
    filter.authors = a?._id ?? null;
  }
  // Archive: ?year=2026 or ?year=2026&month=12 (UTC).
  const year = parseInt(str(req.query.year), 10);
  const month = parseInt(str(req.query.month), 10);
  if (year >= 2000 && year <= 2100) {
    const from = new Date(Date.UTC(year, month >= 1 && month <= 12 ? month - 1 : 0, 1));
    const to = month >= 1 && month <= 12 ? new Date(Date.UTC(year, month, 1)) : new Date(Date.UTC(year + 1, 0, 1));
    filter.publishedAt = { $gte: from, $lt: to < new Date() ? to : new Date() };
  }
  if (req.query.featured === '1') filter.featured = true;
  if (req.query.exclude) filter.slug = { $ne: str(req.query.exclude) };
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
  const [previous, next] = await Promise.all([
    Post.findOne({ ...live(), publishedAt: { $lt: post.publishedAt } }).select('-content').sort({ publishedAt: -1 }),
    Post.findOne({ ...live(), publishedAt: { $gt: post.publishedAt, $lte: new Date() } }).select('-content').sort({ publishedAt: 1 }),
  ]);
  res.json({
    post: serializePost(post),
    related: related.map((p) => serializePost(p, false)),
    previous: previous ? serializePost(previous, false) : null,
    next: next ? serializePost(next, false) : null,
  });
}));

publicRouter.get('/categories', ah(async (_req, res) => {
  const rows = await Post.aggregate<{ _id: string; count: number }>([
    { $match: live() },
    { $unwind: '$categories' },
    { $group: { _id: '$categories', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  const described = new Map(
    (await Taxonomy.find({ kind: 'category' }).select('slug description').lean()).map((t) => [t.slug, t.description]),
  );
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    items: rows.map((r) => ({ name: r._id, slug: slugify(r._id), count: r.count, description: described.get(slugify(r._id)) ?? '' })),
  });
}));

publicRouter.get('/sitemap', ah(async (_req, res) => {
  const [posts, pages] = await Promise.all([
    Post.find(live()).select('slug updatedAt').sort({ publishedAt: -1 }),
    Page.find({ status: 'published', noindex: false, site: 'main', source: null }).select('slug updatedAt').sort({ slug: 1 }),
  ]);
  const at = (d: unknown) => (d as { updatedAt: Date }).updatedAt.toISOString();
  res.json({
    items: posts.map((p) => ({ slug: p.slug, updatedAt: at(p) })),
    // Builder pages live at the site root, not under /blog.
    pages: pages.map((p) => ({ path: pagePath(p.slug), updatedAt: at(p) })),
  });
}));

/** Authors with at least one live post. */
publicRouter.get('/authors', ah(async (_req, res) => {
  const rows = await Post.aggregate<{ _id: unknown; count: number }>([
    { $match: live() },
    { $unwind: '$authors' },
    { $group: { _id: '$authors', count: { $sum: 1 } } },
  ]);
  const authors = await Author.find({ _id: { $in: rows.map((r) => r._id) } }).collation({ locale: 'en' }).sort({ name: 1 });
  const count = new Map(rows.map((r) => [String(r._id), r.count]));
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ items: authors.map((a) => ({ ...authorCard(a)!, count: count.get(String(a._id)) ?? 0 })) });
}));

publicRouter.get('/authors/:slug', ah(async (req, res) => {
  const a = await Author.findOne({ slug: slugify(String(req.params.slug)) });
  if (!a) throw new HttpError(404, 'Author not found');
  const count = await Post.countDocuments({ ...live(), authors: a._id });
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ author: { ...authorCard(a)!, count } });
}));

/** Published-post counts per month, newest first. */
publicRouter.get('/archive', ah(async (_req, res) => {
  const rows = await Post.aggregate<{ _id: { y: number; m: number }; count: number }>([
    { $match: live() },
    { $group: { _id: { y: { $year: '$publishedAt' }, m: { $month: '$publishedAt' } }, count: { $sum: 1 } } },
    { $sort: { '_id.y': -1, '_id.m': -1 } },
  ]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ items: rows.map((r) => ({ year: r._id.y, month: r._id.m, count: r.count })) });
}));

/** Tags with live posts (for tag clouds). */
publicRouter.get('/tags', ah(async (_req, res) => {
  const rows = await Post.aggregate<{ _id: string; count: number }>([
    { $match: live() },
    { $unwind: '$tags' },
    { $group: { _id: '$tags', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: 200 },
  ]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ items: rows.map((r) => ({ name: r._id, slug: slugify(r._id), count: r.count })) });
}));
