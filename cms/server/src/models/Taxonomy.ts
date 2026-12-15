import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

// Managed blog categories and tags. Posts keep the display names in
// post.categories / post.tags; renaming or deleting a term here rewrites them.
export const TAXONOMY_KINDS = ['category', 'tag'] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

const schema = new Schema(
  {
    kind: { type: String, enum: TAXONOMY_KINDS, required: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: '' },
  },
  { timestamps: true },
);
schema.index({ kind: 1, slug: 1 }, { unique: true });

export type TaxonomyDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Taxonomy = mongoose.model('Taxonomy', schema);

/** Post field that holds names of this kind, and its slug mirror. */
export const postFields = (kind: TaxonomyKind) =>
  kind === 'category' ? ({ names: 'categories', slugs: 'categorySlugs' } as const) : ({ names: 'tags', slugs: 'tagSlugs' } as const);
