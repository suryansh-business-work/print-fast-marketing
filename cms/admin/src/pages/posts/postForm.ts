import * as yup from 'yup';
import type { Post, PostAuthor, PostInput, PostStatus } from '../../types';
import { htmlToText, isoToLocalInput, localInputToIso } from '../../utils/format';

export interface PostForm {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImage: string | null;
  coverImageAlt: string;
  categories: string[];
  tags: string[];
  /** Up to 5, in display order (ids are sent; the cards drive the chips). */
  authors: PostAuthor[];
  status: PostStatus;
  publishedAt: string; // datetime-local value, '' = not set
  featured: boolean;
  seoTitle: string;
  seoDescription: string;
}

export const POST_FIELDS: (keyof PostForm)[] = [
  'title',
  'slug',
  'excerpt',
  'content',
  'coverImage',
  'coverImageAlt',
  'categories',
  'tags',
  'authors',
  'status',
  'publishedAt',
  'featured',
  'seoTitle',
  'seoDescription',
];

export const LIMITS = { title: 160, excerpt: 300, seoTitle: 60, seoDescription: 160, coverImageAlt: 200, author: 80, authors: 5 };

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const tag = yup.string().trim().defined().max(60, 'Each entry must be 60 characters or fewer');

export const postSchema: yup.ObjectSchema<PostForm> = yup.object({
  title: yup.string().trim().required('Title is required').max(LIMITS.title, `Keep the title under ${LIMITS.title} characters`),
  slug: yup
    .string()
    .trim()
    .required('Slug is required')
    .max(120, 'Keep the slug under 120 characters')
    .matches(SLUG_PATTERN, 'Use lowercase letters, numbers and single hyphens only (e.g. my-first-post)'),
  excerpt: yup.string().defined().max(LIMITS.excerpt, `The excerpt can be at most ${LIMITS.excerpt} characters`),
  content: yup
    .string()
    .defined()
    .test('has-text', 'Write some content before saving', (value) => htmlToText(value ?? '').length > 0),
  coverImage: yup.string().nullable().defined(),
  coverImageAlt: yup
    .string()
    .defined()
    .max(LIMITS.coverImageAlt, `Alt text can be at most ${LIMITS.coverImageAlt} characters`)
    .when('coverImage', {
      is: (v: string | null) => !!v,
      then: (s) => s.trim().required('Add alt text: describe the cover image for screen readers and search engines'),
    }),
  categories: yup.array(tag).defined().max(10, 'Use at most 10 categories'),
  tags: yup.array(tag).defined().max(30, 'Use at most 30 tags'),
  authors: yup
    .array(yup.mixed<PostAuthor>().defined())
    .defined()
    .min(1, 'Add at least one author')
    .max(LIMITS.authors, `Use at most ${LIMITS.authors} authors`),
  status: yup.mixed<PostStatus>().oneOf(['draft', 'published']).defined(),
  publishedAt: yup
    .string()
    .defined()
    .test('valid-date', 'Enter a valid date and time', (v) => !v || !Number.isNaN(new Date(v).getTime())),
  featured: yup.boolean().defined(),
  seoTitle: yup.string().defined().max(LIMITS.seoTitle, `SEO title can be at most ${LIMITS.seoTitle} characters`),
  seoDescription: yup.string().defined().max(LIMITS.seoDescription, `SEO description can be at most ${LIMITS.seoDescription} characters`),
});

export function emptyPost(authors: PostAuthor[] = []): PostForm {
  return {
    title: '',
    slug: '',
    excerpt: '',
    content: '',
    coverImage: null,
    coverImageAlt: '',
    categories: [],
    tags: [],
    authors,
    status: 'draft',
    publishedAt: '',
    featured: false,
    seoTitle: '',
    seoDescription: '',
  };
}

export function postToForm(p: Post): PostForm {
  return {
    title: p.title ?? '',
    slug: p.slug ?? '',
    excerpt: p.excerpt ?? '',
    content: p.content ?? '',
    coverImage: p.coverImage ?? null,
    coverImageAlt: p.coverImageAlt ?? '',
    categories: p.categories ?? [],
    tags: p.tags ?? [],
    authors: p.authors ?? [],
    status: p.status,
    publishedAt: isoToLocalInput(p.publishedAt),
    featured: !!p.featured,
    seoTitle: p.seoTitle ?? '',
    seoDescription: p.seoDescription ?? '',
  };
}

export function formToInput(v: PostForm): PostInput {
  return {
    title: v.title.trim(),
    slug: v.slug.trim(),
    excerpt: v.excerpt.trim(),
    content: v.content,
    coverImage: v.coverImage || null,
    coverImageAlt: v.coverImage ? v.coverImageAlt.trim() : '',
    categories: v.categories.map((c) => c.trim()).filter(Boolean),
    tags: v.tags.map((t) => t.trim()).filter(Boolean),
    authors: v.authors.map((a) => a.id),
    // Kept for RSS and older clients; the server recomputes it from `authors`.
    authorName: v.authors.map((a) => a.name).join(', '),
    status: v.status,
    publishedAt: localInputToIso(v.publishedAt),
    featured: v.featured,
    seoTitle: v.seoTitle.trim(),
    seoDescription: v.seoDescription.trim(),
  };
}
