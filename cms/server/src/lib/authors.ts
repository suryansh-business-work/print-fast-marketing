import mongoose from 'mongoose';
import { Author, type AuthorDoc } from '../models/Author.js';
import { Post } from '../models/Post.js';
import { HttpError } from './http.js';
import { slugify } from './text.js';

/** Find an author by name, or create one. */
export async function authorByName(name: string): Promise<AuthorDoc | null> {
  const clean = name.trim().slice(0, 80);
  const slug = slugify(clean);
  if (!slug) return null;
  return (
    (await Author.findOne({ slug })) ??
    (await Author.create({ name: clean, slug }).catch(async () => Author.findOne({ slug })))
  );
}

/**
 * Post authors from what a client sent: ids (admin), or {name}/{slug} objects and
 * plain names (imports, the MCP). Falls back to the legacy authorName field.
 */
export async function resolveAuthors(input: unknown, fallbackName = ''): Promise<{ ids: mongoose.Types.ObjectId[]; names: string }> {
  const list = Array.isArray(input) ? input.slice(0, 5) : [];
  const found: AuthorDoc[] = [];
  for (const item of list) {
    let a: AuthorDoc | null = null;
    if (typeof item === 'string' && mongoose.isValidObjectId(item)) {
      a = await Author.findById(item);
      if (!a) throw new HttpError(400, 'One of the authors no longer exists', { authors: 'One of the authors no longer exists' });
    } else if (typeof item === 'string') {
      a = await authorByName(item);
    } else if (item && typeof item === 'object') {
      const o = item as { id?: string; slug?: string; name?: string };
      a = (o.id && mongoose.isValidObjectId(o.id) ? await Author.findById(o.id) : null)
        ?? (o.slug ? await Author.findOne({ slug: slugify(o.slug) }) : null)
        ?? (o.name ? await authorByName(o.name) : null);
    }
    if (a && !found.some((f) => f._id.equals(a!._id))) found.push(a);
  }
  if (!found.length && fallbackName.trim()) {
    for (const name of fallbackName.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean).slice(0, 5)) {
      const a = await authorByName(name);
      if (a && !found.some((f) => f._id.equals(a._id))) found.push(a);
    }
  }
  return { ids: found.map((a) => a._id), names: found.map((a) => a.name).join(', ') };
}

/** One-off: posts written before authors existed get author records from authorName. */
export async function migrateAuthors() {
  const posts = await Post.find({ authorName: { $nin: ['', null] }, $or: [{ authors: { $size: 0 } }, { authors: { $exists: false } }] }).lean();
  for (const p of posts) {
    const { ids, names } = await resolveAuthors([], p.authorName ?? '');
    if (ids.length) await Post.updateOne({ _id: p._id }, { $set: { authors: ids, authorName: names } });
  }
  if (posts.length) console.log(`[cms] linked ${posts.length} post(s) to author records`);
}
