import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { slugify } from '../lib/text.js';
import { AUTHOR_CARD_FIELDS, authorCard } from './Author.js';

const schema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    excerpt: { type: String, default: '' },
    content: { type: String, default: '' },
    coverImage: { type: String, default: null },
    coverImageAlt: { type: String, default: '' },
    categories: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    // Kebab-case copies so /blog/category/<slug>/ can filter on an index.
    categorySlugs: { type: [String], default: [], index: true },
    tagSlugs: { type: [String], default: [], index: true },
    /** Display name(s), kept in step with `authors` (RSS, older clients). */
    authorName: { type: String, default: '' },
    authors: { type: [{ type: Schema.Types.ObjectId, ref: 'Author' }], default: [], index: true },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    publishedAt: { type: Date, default: null, index: true },
    featured: { type: Boolean, default: false },
    seoTitle: { type: String, default: '' },
    seoDescription: { type: String, default: '' },
    ogImage: { type: String, default: '' },
    noindex: { type: Boolean, default: false },
    seoKeywords: { type: String, default: '' },
    canonical: { type: String, default: '' },
    ogTitle: { type: String, default: '' },
    ogDescription: { type: String, default: '' },
    nofollow: { type: Boolean, default: false },
    schemaJson: { type: String, default: '' },
    readingMinutes: { type: Number, default: 1 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true },
);

schema.pre('validate', function () {
  this.categorySlugs = (this.categories ?? []).map(slugify).filter(Boolean);
  this.tagSlugs = (this.tags ?? []).map(slugify).filter(Boolean);
  const words = (this.content ?? '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
  this.readingMinutes = Math.max(1, Math.round(words / 220));
  if (this.status === 'published' && !this.publishedAt) this.publishedAt = new Date();
});

// Every read comes with its authors, in the order they were listed.
schema.pre(/^find/, function (this: mongoose.Query<unknown, unknown>) {
  if (!this.getOptions().lean) this.populate('authors', AUTHOR_CARD_FIELDS);
});
schema.post('save', async function (doc) {
  await doc.populate('authors', AUTHOR_CARD_FIELDS);
});

export type PostDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Post = mongoose.model('Post', schema);

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : null);

export const serializePost = (p: PostDoc, withContent = true) => ({
  id: String(p._id),
  title: p.title,
  slug: p.slug,
  excerpt: p.excerpt,
  content: withContent ? p.content : '',
  coverImage: p.coverImage ?? null,
  coverImageAlt: p.coverImageAlt,
  categories: p.categories,
  tags: p.tags,
  authorName: p.authorName,
  authors: ((p.authors ?? []) as unknown[]).map(authorCard).filter((a): a is NonNullable<ReturnType<typeof authorCard>> => !!a),
  status: p.status,
  publishedAt: iso(p.publishedAt),
  featured: p.featured,
  seoTitle: p.seoTitle,
  seoDescription: p.seoDescription,
  seoKeywords: p.seoKeywords ?? '',
  canonical: p.canonical ?? '',
  ogTitle: p.ogTitle ?? '',
  ogDescription: p.ogDescription ?? '',
  ogImage: p.ogImage ?? '',
  noindex: p.noindex ?? false,
  nofollow: p.nofollow ?? false,
  schemaJson: p.schemaJson ?? '',
  readingMinutes: p.readingMinutes,
  createdAt: iso((p as unknown as { createdAt: Date }).createdAt)!,
  updatedAt: iso((p as unknown as { updatedAt: Date }).updatedAt)!,
});
