import { Router } from 'express';
import { Post } from '../models/Post.js';
import { Page, pagePath } from '../models/Page.js';
import { Submission } from '../models/Submission.js';
import { Media, mediaUrl } from '../models/Media.js';
import { ah, escapeRegex } from '../lib/http.js';
import { hasPermission, requireAuth } from '../middleware/auth.js';
import { featureOn } from '../lib/features.js';

/** Global search (header ⌘K): posts, pages, form submissions and media, limited to what the admin may open. */
export const searchRouter = Router();
searchRouter.use(requireAuth);

const PER_GROUP = 6;

searchRouter.get('/', ah(async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 80);
  const limit = Math.min(Math.max(Number(req.query.limit) || PER_GROUP, 1), 12);
  const empty = { q, posts: [], pages: [], submissions: [], media: [] };
  if (q.length < 2 || !featureOn('search')) return res.json(empty);

  const re = new RegExp(escapeRegex(q), 'i');
  const canBlogs = hasPermission(req, 'blogs') && featureOn('blog.posts') && featureOn('blog');
  const canPages = hasPermission(req, 'pages') && featureOn('pages');
  const canForms = hasPermission(req, 'forms') && featureOn('forms');
  const canMedia = (hasPermission(req, 'blogs') || hasPermission(req, 'pages') || hasPermission(req, 'settings')) && featureOn('media');

  const [posts, pages, submissions, media] = await Promise.all([
    canBlogs && featureOn('search.posts')
      ? Post.find({ $or: [{ title: re }, { slug: re }, { excerpt: re }, { tags: re }, { categories: re }, { authorName: re }] })
          .select('title slug status publishedAt excerpt').sort({ updatedAt: -1 }).limit(limit).lean()
      : [],
    canPages && featureOn('search.pages')
      ? Page.find({ $or: [{ title: re }, { slug: re }, { seoTitle: re }, { seoDescription: re }] })
          .select('title slug site status').sort({ updatedAt: -1 }).limit(limit).lean()
      : [],
    canForms && featureOn('search.submissions')
      ? Submission.find({ $or: [{ searchText: re }, { form: re }] }).select('form fields status createdAt searchText').sort({ createdAt: -1 }).limit(limit).lean()
      : [],
    canMedia && featureOn('search.media')
      ? Media.find({ $or: [{ originalName: re }, { filename: re }] }).select('filename originalName kind mime').sort({ createdAt: -1 }).limit(limit).lean()
      : [],
  ]);

  res.json({
    q,
    posts: posts.map((p) => ({
      id: String(p._id), title: p.title, slug: p.slug, status: p.status,
      snippet: (p.excerpt ?? '').slice(0, 140),
    })),
    pages: pages.map((p) => ({
      id: String(p._id), title: p.title, path: pagePath(p.slug), site: p.site, status: p.status,
    })),
    submissions: submissions.map((s) => {
      const f = (s.fields ?? {}) as Record<string, unknown>;
      const who = String(f.name ?? f.fullName ?? f.email ?? Object.values(f)[0] ?? 'Submission');
      // A short slice of text around the match, so the reason it matched is visible.
      const text = String(s.searchText ?? '');
      const at = text.search(re);
      const snippet = at < 0 ? '' : text.slice(Math.max(0, at - 30), at + 90).replace(/\s+/g, ' ');
      return { id: String(s._id), form: s.form, who: who.slice(0, 80), status: s.status, createdAt: (s as unknown as { createdAt: Date }).createdAt.toISOString(), snippet };
    }),
    media: media.map((m) => ({
      id: String(m._id), name: m.originalName || m.filename, url: mediaUrl(m.filename), kind: m.kind,
    })),
  });
}));
