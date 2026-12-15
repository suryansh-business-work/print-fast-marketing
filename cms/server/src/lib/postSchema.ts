import * as yup from 'yup';
import { slugify } from './text.js';

export const RESERVED_POST_SLUGS = ['search', 'authors', 'author', 'archive', 'category', 'tag', 'cms-fragment', 'rss-xml', 'sitemap-xml', 'page'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const list = (max: number) =>
  yup
    .array(yup.string().trim().max(60).required())
    .max(max)
    .default([])
    .transform((v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))] : []));

export const postSchema = yup.object({
  title: yup.string().trim().required('Title is required').max(160, 'Keep the title under 160 characters'),
  slug: yup
    .string()
    .trim()
    .lowercase()
    .default('')
    .test('slug', 'Use lowercase letters, numbers and single hyphens', (v) => !v || SLUG.test(v))
    // Blog routes that would hide a post with this slug (cms/blog/src/pages).
    .test('reserved', 'This address is used by the blog itself; pick another slug', (v) => !v || !RESERVED_POST_SLUGS.includes(v))
    .max(96, 'Keep the slug under 96 characters'),
  excerpt: yup.string().trim().max(300, 'Keep the excerpt under 300 characters').default(''),
  content: yup.string().default('').max(2_000_000, 'Content is too large'),
  coverImage: yup.string().trim().nullable().default(null).max(1000),
  coverImageAlt: yup.string().trim().max(200).default(''),
  categories: list(10),
  tags: list(20),
  authorName: yup.string().trim().max(200).default(''),
  /** Author ids (admin) — or names / {name} objects from imports and the MCP. Resolved by lib/authors.ts. */
  authors: yup.array(yup.mixed().required()).max(5, 'Use at most 5 authors').default([]),
  status: yup.string().oneOf(['draft', 'published'] as const).default('draft'),
  publishedAt: yup
    .date()
    .nullable()
    .default(null)
    .transform((v, orig) => (orig === '' || orig == null ? null : v))
    .typeError('Enter a valid date'),
  featured: yup.boolean().default(false),
  seoTitle: yup.string().trim().max(70, 'Keep the SEO title under 70 characters').default(''),
  seoDescription: yup.string().trim().max(200, 'Keep the SEO description under 200 characters').default(''),
});

export type PostInput = yup.InferType<typeof postSchema>;

export const resolveSlug = (input: { slug: string; title: string }) => {
  const slug = input.slug || slugify(input.title) || `post-${Date.now().toString(36)}`;
  return RESERVED_POST_SLUGS.includes(slug) ? `${slug}-post` : slug;
};
