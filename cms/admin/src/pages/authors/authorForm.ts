import * as yup from 'yup';
import type { Author } from '../../types';

// Mirrors cms/server/src/routes/authors.ts (authorSchema).

export interface AuthorValues {
  name: string;
  slug: string;
  role: string;
  bio: string;
  avatar: string;
  email: string;
  website: string;
  social: { linkedin: string; twitter: string; facebook: string; instagram: string };
}

const url = (label: string) =>
  yup
    .string()
    .trim()
    .defined()
    .max(300, 'Keep the link under 300 characters')
    .test('url', `${label}: use a full https:// link`, (v) => !v || /^https?:\/\/\S+$/i.test(v));

export const authorSchema: yup.ObjectSchema<AuthorValues> = yup.object({
  name: yup.string().trim().required('Name is required').max(80, 'Keep the name under 80 characters'),
  slug: yup
    .string()
    .trim()
    .defined()
    .max(80, 'Keep the URL name under 80 characters')
    .test('slug', 'Use lowercase letters, numbers and single hyphens', (v) => !v || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)),
  role: yup.string().trim().defined().max(80, 'Keep the role under 80 characters'),
  bio: yup.string().trim().defined().max(1000, 'Keep the bio under 1000 characters'),
  avatar: yup
    .string()
    .trim()
    .defined()
    .max(1000)
    .test('avatar', 'Upload a photo or use a full https:// link', (v) => !v || /^(\/(?!\/)|https?:\/\/)/.test(v)),
  email: yup.string().trim().defined().email('Enter a valid email address').max(200),
  website: url('Website'),
  social: yup.object({
    linkedin: url('LinkedIn'),
    twitter: url('X / Twitter'),
    facebook: url('Facebook'),
    instagram: url('Instagram'),
  }),
});

export const AUTHOR_FIELDS = ['name', 'slug', 'role', 'bio', 'avatar', 'email', 'website', 'social.linkedin', 'social.twitter', 'social.facebook', 'social.instagram'];

export const emptyAuthor = (name = ''): AuthorValues => ({
  name,
  slug: '',
  role: '',
  bio: '',
  avatar: '',
  email: '',
  website: '',
  social: { linkedin: '', twitter: '', facebook: '', instagram: '' },
});

export const authorToValues = (a: Author): AuthorValues => ({
  name: a.name ?? '',
  slug: a.slug ?? '',
  role: a.role ?? '',
  bio: a.bio ?? '',
  avatar: a.avatar ?? '',
  email: a.email ?? '',
  website: a.website ?? '',
  social: {
    linkedin: a.social?.linkedin ?? '',
    twitter: a.social?.twitter ?? '',
    facebook: a.social?.facebook ?? '',
    instagram: a.social?.instagram ?? '',
  },
});

export const valuesToInput = (v: AuthorValues) => ({
  name: v.name.trim(),
  slug: v.slug.trim().toLowerCase(),
  role: v.role.trim(),
  bio: v.bio.trim(),
  avatar: v.avatar.trim(),
  email: v.email.trim().toLowerCase(),
  website: v.website.trim(),
  social: {
    linkedin: v.social.linkedin.trim(),
    twitter: v.social.twitter.trim(),
    facebook: v.social.facebook.trim(),
    instagram: v.social.instagram.trim(),
  },
});

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('') || '?';
