import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

// Blog authors. A post lists one or more (Post.authors, in display order).
const schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, default: '' },
    bio: { type: String, default: '' },
    avatar: { type: String, default: '' },
    email: { type: String, default: '' },
    website: { type: String, default: '' },
    social: {
      linkedin: { type: String, default: '' },
      twitter: { type: String, default: '' },
      facebook: { type: String, default: '' },
      instagram: { type: String, default: '' },
    },
  },
  { timestamps: true, minimize: false },
);

export type AuthorDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Author = mongoose.model('Author', schema);

/** Fields every post response carries for each author. */
export const AUTHOR_CARD_FIELDS = 'name slug role bio avatar website social';

export const serializeAuthor = (a: AuthorDoc, counts?: { total: number; published: number }) => ({
  id: String(a._id),
  name: a.name,
  slug: a.slug,
  role: a.role,
  bio: a.bio,
  avatar: a.avatar,
  email: a.email,
  website: a.website,
  social: {
    linkedin: a.social?.linkedin ?? '',
    twitter: a.social?.twitter ?? '',
    facebook: a.social?.facebook ?? '',
    instagram: a.social?.instagram ?? '',
  },
  ...(counts ? { postCount: counts.total, publishedCount: counts.published } : {}),
});

/** Public card: no e-mail. */
export const authorCard = (a: unknown) => {
  if (!a || typeof a !== 'object' || !('name' in a)) return null;
  const { email: _e, ...rest } = serializeAuthor(a as AuthorDoc);
  return rest;
};
