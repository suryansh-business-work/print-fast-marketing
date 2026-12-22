import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import archiver from 'archiver';
import AdmZip from 'adm-zip';
import { Post, serializePost, type PostDoc } from '../models/Post.js';
import { Media, mediaUrl } from '../models/Media.js';
import { Taxonomy } from '../models/Taxonomy.js';
import { ah, escapeRegex, HttpError, pageParams, str, validate } from '../lib/http.js';
import { postSchema, resolveSlug, type PostInput } from '../lib/postSchema.js';
import { sanitizePostHtml } from '../lib/sanitize.js';
import { resolveAuthors } from '../lib/authors.js';
import { slugify } from '../lib/text.js';
import { sniffImage, uniqueFilename, zipUpload, IMAGE_EXT } from '../lib/uploads.js';
import { config } from '../config.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { featureOn, requireFeature } from '../lib/features.js';
import { deleteRevisions, pick, POST_SNAPSHOT_KEYS, recordRevision } from '../lib/revisions.js';
import { Revision, serializeRevision } from '../models/Revision.js';

export const postsRouter = Router();
postsRouter.use(requireAuth, requirePermission('blogs'));

/** Blog → Schedule posts for later (Settings → Advanced): off means a post can only go live now. */
function assertSchedulingAllowed(input: { status: string; publishedAt?: Date | null }) {
  if (input.status === 'published' && input.publishedAt && input.publishedAt.getTime() > Date.now() + 60_000 && !featureOn('blog.schedule.picker')) {
    throw new HttpError(400, 'Scheduling posts is switched off in Settings → Advanced.', { publishedAt: 'Scheduling is switched off: leave the date empty or use a past date' });
  }
}

const withAuthors = async (input: PostInput) => {
  const { ids, names } = await resolveAuthors(input.authors, input.authorName);
  return { ...input, authors: ids, authorName: names };
};

const toDoc = (input: Omit<PostInput, 'authors'> & { authors: unknown[] }) => ({
  ...input,
  slug: resolveSlug(input),
  content: sanitizePostHtml(input.content),
  coverImage: input.coverImage || null,
});

async function assertSlugFree(slug: string, exceptId?: string) {
  const clash = await Post.findOne({ slug, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).select('_id');
  if (clash) throw new HttpError(409, 'Another post already uses this slug', { slug: 'Already used by another post' });
}

/** What a revision stores: the post as the API returns it (authors as cards). */
const snapshotOf = (p: PostDoc) => pick(serializePost(p) as unknown as Record<string, unknown>, POST_SNAPSHOT_KEYS);

async function findPost(id: string) {
  const post = await Post.findById(id).catch(() => null);
  if (!post) throw new HttpError(404, 'Post not found');
  return post;
}

postsRouter.get('/', ah(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query);
  const filter: Record<string, unknown> = {};
  const search = str(req.query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: rx }, { slug: rx }, { excerpt: rx }, { tags: rx }];
  }
  const status = str(req.query.status);
  if (status === 'draft') filter.status = 'draft';
  // A published post whose date is still ahead is "scheduled": not live until then.
  else if (status === 'published') Object.assign(filter, { status: 'published', publishedAt: { $lte: new Date() } });
  else if (status === 'scheduled') Object.assign(filter, { status: 'published', publishedAt: { $gt: new Date() } });
  const category = str(req.query.category);
  if (category) filter.categorySlugs = slugify(category);
  const [items, total] = await Promise.all([
    Post.find(filter).select('-content').sort({ updatedAt: -1 }).skip(skip).limit(limit),
    Post.countDocuments(filter),
  ]);
  res.json({ items: items.map((p) => serializePost(p, false)), total, page, limit });
}));

postsRouter.get('/meta', ah(async (_req, res) => {
  const [categories, tags, authors, managed] = await Promise.all([
    Post.distinct('categories'),
    Post.distinct('tags'),
    Post.distinct('authorName'),
    Taxonomy.find().select('kind name').lean(),
  ]);
  // Managed terms (Categories & tags screen) plus anything already on a post, deduped by slug.
  const merge = (kind: 'category' | 'tag', used: unknown[]) => [
    ...new Map(
      [...managed.filter((t) => t.kind === kind).map((t) => t.name), ...(used as string[])]
        .filter(Boolean)
        .map((n) => [slugify(n), n] as const),
    ).values(),
  ];
  const sort = (a: unknown[]) => (a as string[]).filter(Boolean).sort((x, y) => x.localeCompare(y));
  res.json({ categories: sort(merge('category', categories)), tags: sort(merge('tag', tags)), authors: sort(authors) });
}));

// ---------------------------------------------------------------------------
// Export: posts.json + every /media file the selected posts reference.
// ---------------------------------------------------------------------------
const MEDIA_REF = /(?:https?:\/\/[^"'\s)]+)?\/media\/([A-Za-z0-9._-]+)/g;

const mediaRefs = (p: Pick<PostDoc, 'content' | 'coverImage'>) => {
  const names = new Set<string>();
  for (const src of [p.content ?? '', p.coverImage ?? '']) {
    for (const m of src.matchAll(MEDIA_REF)) names.add(m[1]);
  }
  return names;
};

postsRouter.get('/export', requireFeature('blog.posts.import'), ah(async (req, res) => {
  const ids = str(req.query.ids).split(',').map((s) => s.trim()).filter(Boolean);
  const posts = await Post.find(ids.length ? { _id: { $in: ids } } : {}).sort({ createdAt: 1 });
  const files = new Set<string>();
  posts.forEach((p) => mediaRefs(p).forEach((f) => files.add(f)));

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="printfast-blog-export-${stamp}.zip"`);

  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('error', (err) => res.destroy(err));
  zip.pipe(res);
  zip.append(
    JSON.stringify(
      {
        format: 'printfast-blog-export',
        version: 1,
        exportedAt: new Date().toISOString(),
        posts: posts.map((p) => {
          const { id: _id, readingMinutes: _r, ...rest } = serializePost(p);
          return rest;
        }),
      },
      null,
      2,
    ),
    { name: 'posts.json' },
  );
  for (const name of files) {
    const full = path.join(config.uploadsDir, name);
    if (fs.existsSync(full)) zip.file(full, { name: `media/${name}` });
  }
  await zip.finalize();
}));

// ---------------------------------------------------------------------------
// Import: restore a zip made by /export. Images are re-validated by magic bytes,
// written under fresh names when needed, and every URL in the posts rewritten.
// ---------------------------------------------------------------------------
postsRouter.post('/import', requireFeature('blog.posts.import'), zipUpload.single('file'), ah(async (req, res) => {
  const upload = req.file;
  if (!upload) throw new HttpError(400, 'Choose a .zip file to import', { file: 'Choose a .zip file' });
  const mode = str(req.body?.mode) === 'skip' ? 'skip' : 'merge';
  try {
    let zip: AdmZip;
    try {
      zip = new AdmZip(upload.path);
    } catch {
      throw new HttpError(400, 'That file is not a valid zip archive', { file: 'Not a valid zip' });
    }
    const entries = zip.getEntries();
    if (entries.length > 5000) throw new HttpError(400, 'The archive has too many files');
    const manifest = entries.find((e) => e.entryName === 'posts.json' || e.entryName.endsWith('/posts.json'));
    if (!manifest) throw new HttpError(400, 'posts.json was not found in the archive', { file: 'Missing posts.json' });

    let data: { posts?: unknown[] };
    try {
      data = JSON.parse(manifest.getData().toString('utf8'));
    } catch {
      throw new HttpError(400, 'posts.json is not valid JSON');
    }
    if (!Array.isArray(data.posts)) throw new HttpError(400, 'posts.json has no "posts" list');

    // 1) media
    const rename = new Map<string, string>();
    let mediaCount = 0;
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const m = /^(?:.*\/)?media\/([A-Za-z0-9._-]+)$/.exec(entry.entryName);
      if (!m) continue;
      const name = m[1];
      const ext = path.extname(name).slice(1).toLowerCase();
      if (!Object.values(IMAGE_EXT).includes(ext === 'jpeg' ? 'jpg' : ext)) continue;
      if (entry.header.size > 20 * 1024 * 1024) continue;
      const buf = entry.getData();
      const mime = sniffImage(buf);
      if (!mime) continue;

      const target = path.join(config.uploadsDir, name);
      let finalName = name;
      if (fs.existsSync(target)) {
        const same = fs.statSync(target).size === buf.length && fs.readFileSync(target).equals(buf);
        if (!same) finalName = uniqueFilename(name, mime);
      }
      if (finalName !== name || !fs.existsSync(target)) {
        fs.writeFileSync(path.join(config.uploadsDir, finalName), buf);
      }
      await Media.updateOne(
        { filename: finalName },
        { $setOnInsert: { filename: finalName, originalName: name, mime, size: buf.length, uploadedBy: req.admin!._id } },
        { upsert: true },
      );
      rename.set(name, finalName);
      mediaCount++;
    }

    const rewrite = (s: string) =>
      s.replace(MEDIA_REF, (whole, name: string) => (rename.has(name) ? mediaUrl(rename.get(name)!) : whole));

    // 2) posts
    let created = 0;
    let updated = 0;
    let skipped = 0;
    for (const raw of data.posts) {
      let input: PostInput;
      try {
        input = await validate(postSchema, raw);
      } catch {
        skipped++;
        continue;
      }
      const doc = toDoc({
        ...(await withAuthors(input)),
        content: rewrite(input.content),
        coverImage: input.coverImage ? rewrite(input.coverImage) : null,
      });
      const existing = await Post.findOne({ slug: doc.slug });
      if (existing) {
        if (mode === 'skip') {
          skipped++;
          continue;
        }
        existing.set({ ...doc, updatedBy: req.admin!._id });
        await existing.save();
        updated++;
      } else {
        await Post.create({ ...doc, createdBy: req.admin!._id, updatedBy: req.admin!._id });
        created++;
      }
    }
    res.json({ created, updated, skipped, media: mediaCount });
  } finally {
    fs.rm(upload.path, { force: true }, () => undefined);
  }
}));

// ---------------------------------------------------------------------------
// Revisions: the newest 20 versions of a post, who saved them and how.
// ---------------------------------------------------------------------------
postsRouter.get('/:id/revisions', requireFeature('blog.posts.revisions'), ah(async (req, res) => {
  const post = await findPost(String(req.params.id));
  const items = await Revision.find({ entity: 'post', entityId: post._id }).sort({ version: -1 }).select('-snapshot');
  res.json({ items: items.map((r) => serializeRevision(r)) });
}));

postsRouter.get('/:id/revisions/:rev', requireFeature('blog.posts.revisions'), ah(async (req, res) => {
  const rev = await Revision.findOne({ _id: String(req.params.rev), entity: 'post', entityId: String(req.params.id) }).catch(() => null);
  if (!rev) throw new HttpError(404, 'Revision not found');
  res.json({ revision: serializeRevision(rev, true) });
}));

postsRouter.post('/:id/revisions/:rev/restore', requireFeature('blog.posts.revisions'), ah(async (req, res) => {
  const post = await findPost(String(req.params.id));
  const rev = await Revision.findOne({ _id: String(req.params.rev), entity: 'post', entityId: post._id }).catch(() => null);
  if (!rev) throw new HttpError(404, 'Revision not found');
  const before = snapshotOf(post);
  const snap = rev.snapshot as Record<string, unknown>;
  const input = await validate(postSchema, {
    ...pick(snap, POST_SNAPSHOT_KEYS),
    authors: ((snap.authors as Array<{ id?: string } | string>) ?? []).map((a) => (typeof a === 'string' ? a : { id: a.id })),
    // Restoring brings back content, not whether the post is live.
    status: post.status,
    publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
  });
  const doc = toDoc(await withAuthors(input));
  await assertSlugFree(doc.slug, String(post._id));
  post.set({ ...doc, updatedBy: req.admin!._id });
  await post.save();
  await recordRevision({ entity: 'post', id: post._id, before, after: snapshotOf(post), req, editor: 'restore' });
  res.json({ post: serializePost(post), restoredVersion: rev.version });
}));

postsRouter.get('/:id', ah(async (req, res) => {
  res.json({ post: serializePost(await findPost(String(req.params.id))) });
}));

postsRouter.post('/', requireFeature('blog.posts.create'), ah(async (req, res) => {
  const input = await validate(postSchema, req.body);
  assertSchedulingAllowed(input);
  const doc = toDoc(await withAuthors(input));
  await assertSlugFree(doc.slug);
  const post = await Post.create({ ...doc, createdBy: req.admin!._id, updatedBy: req.admin!._id });
  await recordRevision({ entity: 'post', id: post._id, before: null, after: snapshotOf(post), req });
  res.status(201).json({ post: serializePost(post) });
}));

postsRouter.put('/:id', ah(async (req, res) => {
  const post = await findPost(String(req.params.id));
  const input = await validate(postSchema, req.body);
  assertSchedulingAllowed(input);
  const doc = toDoc(await withAuthors(input));
  await assertSlugFree(doc.slug, String(post._id));
  const before = snapshotOf(post);
  post.set({ ...doc, updatedBy: req.admin!._id });
  await post.save();
  await recordRevision({ entity: 'post', id: post._id, before, after: snapshotOf(post), req });
  res.json({ post: serializePost(post) });
}));

postsRouter.post('/:id/duplicate', requireFeature('blog.posts.create'), ah(async (req, res) => {
  const src = await findPost(String(req.params.id));
  let slug = `${src.slug}-copy`.slice(0, 90);
  for (let i = 2; await Post.exists({ slug }); i++) slug = `${src.slug}-copy-${i}`.slice(0, 96);
  const { _id, createdAt: _c, updatedAt: _u, ...rest } = src.toObject() as Record<string, unknown>;
  void _id;
  const post = await Post.create({
    ...rest,
    authors: ((src.authors ?? []) as Array<{ _id?: unknown }>).map((a) => a._id ?? a),
    title: `${src.title} (copy)`.slice(0, 160),
    slug,
    status: 'draft',
    publishedAt: null,
    featured: false,
    createdBy: req.admin!._id,
    updatedBy: req.admin!._id,
  });
  res.status(201).json({ post: serializePost(post) });
}));

postsRouter.delete('/:id', requireFeature('blog.posts.delete'), ah(async (req, res) => {
  const post = await findPost(String(req.params.id));
  await post.deleteOne();
  await deleteRevisions('post', post._id);
  res.status(204).end();
}));
