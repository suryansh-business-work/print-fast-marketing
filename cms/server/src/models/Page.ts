import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

// A builder page served on print-fast.com/<slug>/ (see routes/pages.ts and the
// page fallback in index.ts). Sections are validated per type by pageSchema.
const schema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    site: { type: String, enum: ['main', 'shop'], default: 'main' },
    // '' is the site's home page.
    slug: { type: String, default: '', lowercase: true, trim: true },
    /** Set when imported from a built-in page: the CMS copy replaces it once published. */
    source: { type: new Schema({ path: String, importedAt: Date }, { _id: false }), default: null },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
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
    sections: { type: [Schema.Types.Mixed], default: [] },
    publishedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true, minimize: false },
);

schema.index({ site: 1, slug: 1 }, { unique: true });

schema.pre('validate', function () {
  if (this.status === 'published' && !this.publishedAt) this.publishedAt = new Date();
});

export type PageDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Page = mongoose.model('Page', schema);

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : null);

export const pagePath = (slug: string) => (slug ? `/${slug}/` : '/');

export const serializePage = (p: PageDoc, withSections = true) => ({
  id: String(p._id),
  title: p.title,
  site: p.site as 'main' | 'shop',
  slug: p.slug,
  path: pagePath(p.slug),
  source: p.source?.path ? { path: p.source.path, importedAt: iso(p.source.importedAt) } : null,
  status: p.status,
  seoTitle: p.seoTitle,
  seoDescription: p.seoDescription,
  ogImage: p.ogImage,
  noindex: p.noindex,
  seoKeywords: p.seoKeywords ?? '',
  canonical: p.canonical ?? '',
  ogTitle: p.ogTitle ?? '',
  ogDescription: p.ogDescription ?? '',
  nofollow: p.nofollow ?? false,
  schemaJson: p.schemaJson ?? '',
  sections: withSections ? (p.sections as unknown[]) : [],
  sectionCount: (p.sections ?? []).length,
  publishedAt: iso(p.publishedAt),
  createdAt: iso((p as unknown as { createdAt: Date }).createdAt)!,
  updatedAt: iso((p as unknown as { updatedAt: Date }).updatedAt)!,
});
