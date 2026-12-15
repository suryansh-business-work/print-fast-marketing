import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { SEO_FIELD_KEYS } from '../lib/seoSchema.js';

/** SEO for one URL that isn't a CMS page or post: built-in site pages, blog listings. */
const schema = new Schema(
  {
    site: { type: String, enum: ['main', 'shop'], required: true },
    /** Normalised: "/", "/about-us/", "/blog/category/x/". */
    path: { type: String, required: true },
    seoTitle: { type: String, default: '' },
    seoDescription: { type: String, default: '' },
    seoKeywords: { type: String, default: '' },
    canonical: { type: String, default: '' },
    ogTitle: { type: String, default: '' },
    ogDescription: { type: String, default: '' },
    ogImage: { type: String, default: '' },
    noindex: { type: Boolean, default: false },
    nofollow: { type: Boolean, default: false },
    schemaJson: { type: String, default: '' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true },
);
schema.index({ site: 1, path: 1 }, { unique: true });

export type SeoOverrideDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const SeoOverride = mongoose.model('SeoOverride', schema);

export const serializeOverride = (o: SeoOverrideDoc) => ({
  id: String(o._id),
  site: o.site,
  path: o.path,
  ...Object.fromEntries(SEO_FIELD_KEYS.map((k) => [k, (o as unknown as Record<string, unknown>)[k]])),
  updatedAt: (o as unknown as { updatedAt: Date }).updatedAt,
});
