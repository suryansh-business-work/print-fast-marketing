import * as yup from 'yup';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '../../api/client';
import type { CmsPage, PageStatus } from '../../types';
import { htmlToText } from '../../utils/format';
import { LIMITS, MAX_SECTIONS, normalizeSection, sectionToInput, SECTION_TYPES, type SectionForm, type SectionType } from './sections';

// Client mirror of cms/server/src/lib/pageSchema.ts so problems show inline before saving.

export type SiteKey = 'main' | 'shop';

export const SITES: { value: SiteKey; label: string; origin: string; host: string }[] = [
  { value: 'main', label: 'print-fast.com', origin: '', host: 'print-fast.com' },
  { value: 'shop', label: 'shop.print-fast.com', origin: 'https://shop.print-fast.com', host: 'shop.print-fast.com' },
];

export const siteHost = (site: string) => SITES.find((s) => s.value === site)?.host ?? 'print-fast.com';

/** Public URL of a page; '' slug = the site's home page. Main-site links stay relative. */
export function publicUrl(site: string, slug: string): string {
  const origin = site === 'shop' ? 'https://shop.print-fast.com' : '';
  return `${origin}/${slug ? slug + '/' : ''}`;
}

/** Saved version of a page (draft or live) inside the real site, for signed-in admins. */
export const previewUrl = (id: string) => `/admin/preview/${encodeURIComponent(id)}`;

export interface PageForm {
  title: string;
  site: SiteKey;
  slug: string;
  status: PageStatus;
  seoTitle: string;
  seoDescription: string;
  ogImage: string;
  noindex: boolean;
  sections: SectionForm[];
}

export const PAGE_LIMITS = { title: 160, slug: 160, seoTitle: 70, seoDescription: 200 };

/** Path segments: lowercase kebab, '/' between, no leading/trailing slash. */
export const PAGE_PATH = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
/** First segments that belong to other apps on print-fast.com. */
export const RESERVED_ROOTS = ['admin', 'blog', 'api', 'media', 'healthz', 'shop-print-fast', '_astro', 'images', 'fonts', 'lp'];

const HREF = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i;
const IMG = /^(\/(?!\/)|https?:\/\/)/i;

const text = (max: number) => yup.string().trim().max(max, `Keep this under ${max} characters`).default('');
const reqText = (max: number, msg: string) => text(max).required(msg);
const href = () =>
  yup
    .string()
    .trim()
    .max(LIMITS.link, 'This link is too long')
    .default('')
    .test('href', 'Use a path like /contact-us/ or a full https:// link', (v) => !v || HREF.test(v));
const img = () =>
  yup
    .string()
    .trim()
    .max(LIMITS.link)
    .default('')
    .test('img', 'Upload an image or use a full https:// link', (v) => !v || IMG.test(v));
const columns = () => yup.number().oneOf([2, 3, 4]).default(3);

/** label + link: each requires the other (errors land on the empty one). */
const withPairs = <S extends yup.AnyObjectSchema>(schema: S, pairs: Array<[string, string]>) =>
  schema.test('pairs', 'Complete the button', function (v) {
    const value = (v ?? {}) as Record<string, string>;
    const prefix = this.path ? `${this.path}.` : '';
    for (const [label, link] of pairs) {
      if (value[link]?.trim() && !value[label]?.trim()) return this.createError({ path: `${prefix}${label}`, message: 'Add the button text' });
      if (value[label]?.trim() && !value[link]?.trim()) return this.createError({ path: `${prefix}${link}`, message: 'Add where the button goes' });
    }
    return true;
  });

const linkPair = (label: string, link: string) => ({ [label]: text(LIMITS.buttonLabel), [link]: href() });

const base = {
  id: yup.string().trim().max(40).required(),
  hidden: yup.boolean().default(false),
  background: yup.string().oneOf(['white', 'muted', 'navy']).default('white'),
  anchor: yup
    .string()
    .trim()
    .max(LIMITS.anchor, `Keep this under ${LIMITS.anchor} characters`)
    .default('')
    .test('anchor', 'Start with a letter; use lowercase letters, numbers and hyphens', (v) => !v || /^[a-z][a-z0-9-]*$/.test(v)),
};

const items = (schema: yup.AnyObjectSchema, min: number, max: number, minMsg: string, maxMsg: string) =>
  yup.array(schema).min(min, minMsg).max(max, maxMsg).default([]);

const shapes: Record<SectionType, yup.AnyObjectSchema> = {
  hero: withPairs(
    yup.object({
      ...base,
      eyebrow: text(LIMITS.eyebrow),
      heading: reqText(LIMITS.heading, 'Add a heading'),
      subheading: text(LIMITS.subheading),
      image: img(),
      imageAlt: text(LIMITS.alt),
      align: yup.string().oneOf(['left', 'center']).default('left'),
      ...linkPair('primaryLabel', 'primaryHref'),
      ...linkPair('secondaryLabel', 'secondaryHref'),
    }),
    [
      ['primaryLabel', 'primaryHref'],
      ['secondaryLabel', 'secondaryHref'],
    ],
  ),
  richText: yup.object({
    ...base,
    heading: text(LIMITS.heading),
    body: yup
      .string()
      .default('')
      .test('body', 'Add some content', (v) => !!htmlToText(v ?? '') || /<(img|iframe)/i.test(v ?? '')),
    width: yup.string().oneOf(['narrow', 'wide']).default('narrow'),
  }),
  imageText: withPairs(
    yup.object({
      ...base,
      eyebrow: text(LIMITS.eyebrow),
      heading: reqText(LIMITS.heading, 'Add a heading'),
      body: yup.string().default(''),
      image: img().required('Add an image'),
      imageAlt: text(LIMITS.alt),
      imagePosition: yup.string().oneOf(['left', 'right']).default('right'),
      ...linkPair('ctaLabel', 'ctaHref'),
    }),
    [['ctaLabel', 'ctaHref']],
  ),
  cards: yup.object({
    ...base,
    eyebrow: text(LIMITS.eyebrow),
    heading: text(LIMITS.heading),
    intro: text(LIMITS.intro),
    columns: columns(),
    items: items(
      withPairs(
        yup.object({
          title: reqText(LIMITS.cardTitle, 'Add a card title'),
          text: text(LIMITS.cardText),
          image: img(),
          imageAlt: text(LIMITS.alt),
          ...linkPair('linkLabel', 'href'),
        }),
        [['linkLabel', 'href']],
      ),
      1,
      12,
      'Add at least one card',
      'Use at most 12 cards',
    ),
  }),
  stats: yup.object({
    ...base,
    heading: text(LIMITS.heading),
    items: items(
      yup.object({ value: reqText(LIMITS.statValue, 'Add a value'), label: reqText(LIMITS.statLabel, 'Add a label') }),
      1,
      6,
      'Add at least one figure',
      'Use at most 6 figures',
    ),
  }),
  cta: withPairs(
    yup.object({
      ...base,
      heading: reqText(LIMITS.heading, 'Add a heading'),
      text: text(LIMITS.text),
      ...linkPair('primaryLabel', 'primaryHref'),
      ...linkPair('secondaryLabel', 'secondaryHref'),
    }),
    [
      ['primaryLabel', 'primaryHref'],
      ['secondaryLabel', 'secondaryHref'],
    ],
  ),
  faq: yup.object({
    ...base,
    heading: text(LIMITS.heading),
    intro: text(LIMITS.intro),
    items: items(
      yup.object({ question: reqText(LIMITS.question, 'Add the question'), answer: reqText(LIMITS.answer, 'Add the answer') }),
      1,
      30,
      'Add at least one question',
      'Use at most 30 questions',
    ),
  }),
  gallery: yup.object({
    ...base,
    heading: text(LIMITS.heading),
    columns: columns(),
    items: items(
      yup.object({ src: img().required('Add an image'), alt: text(LIMITS.alt), caption: text(LIMITS.caption) }),
      1,
      24,
      'Add at least one image',
      'Use at most 24 images',
    ),
  }),
  html: yup.object({
    ...base,
    label: text(160),
    html: yup.string().default('').max(1_000_000, 'This section is too large'),
    locked: yup.boolean().default(false),
    signature: yup.string().default(''),
  }),
  video: yup.object({
    ...base,
    heading: text(LIMITS.heading),
    url: yup
      .string()
      .trim()
      .required('Add a YouTube or Vimeo link')
      .test('video', 'Use a YouTube or Vimeo link', (v) => !!v && !!videoEmbedUrl(v)),
    caption: text(LIMITS.videoCaption),
  }),
};

/** YouTube / Vimeo share or watch URL -> embed URL, or null (same rules as the server). */
export function videoEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1).split('/')[0]}`;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const id = u.searchParams.get('v') ?? u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)/)?.[1];
      return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const id = u.pathname.match(/(\d{5,})/)?.[1];
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch {
    /* not a URL */
  }
  return null;
}

const sectionSchema = yup.lazy((value: { type?: string } | undefined) => {
  const type = value?.type as SectionType;
  if (!SECTION_TYPES.includes(type)) return yup.object({ type: yup.string().oneOf([...SECTION_TYPES], 'Unknown section type').required() });
  return shapes[type];
});

export const normalizeSlug = (v: string) =>
  (v ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '');

export const pageSchema = yup.object({
  title: yup.string().trim().required('Title is required').max(PAGE_LIMITS.title, `Keep the title under ${PAGE_LIMITS.title} characters`),
  slug: yup
    .string()
    .transform((v: string) => normalizeSlug(v))
    .default('')
    .max(PAGE_LIMITS.slug, `Keep the URL under ${PAGE_LIMITS.slug} characters`)
    // '' is the site's home page.
    .test('slug', 'Use lowercase words with hyphens, and / between levels (e.g. services/yard-signs)', (v) => !v || PAGE_PATH.test(v))
    .test('reserved', 'This address belongs to another part of the site', (v) => !v || !RESERVED_ROOTS.includes(v.split('/')[0])),
  site: yup.string().oneOf(['main', 'shop'], 'Pick a website').default('main'),
  status: yup.string().oneOf(['draft', 'published']).default('draft'),
  seoTitle: text(PAGE_LIMITS.seoTitle),
  seoDescription: text(PAGE_LIMITS.seoDescription),
  ogImage: img(),
  noindex: yup.boolean().default(false),
  sections: yup.array(sectionSchema as unknown as yup.AnyObjectSchema).max(MAX_SECTIONS, `Use at most ${MAX_SECTIONS} sections`).default([]),
});

export function emptyPage(): PageForm {
  return { title: '', site: 'main', slug: '', status: 'draft', seoTitle: '', seoDescription: '', ogImage: '', noindex: false, sections: [] };
}

export function pageToForm(p: CmsPage): PageForm {
  return {
    title: p.title ?? '',
    site: p.site === 'shop' ? 'shop' : 'main',
    slug: p.slug ?? '',
    status: p.status,
    seoTitle: p.seoTitle ?? '',
    seoDescription: p.seoDescription ?? '',
    ogImage: p.ogImage ?? '',
    noindex: !!p.noindex,
    sections: (p.sections ?? []).map((s) => normalizeSection(s)).filter((s): s is SectionForm => !!s),
  };
}

export function formToInput(v: PageForm) {
  return {
    title: v.title.trim(),
    site: v.site,
    slug: normalizeSlug(v.slug),
    status: v.status,
    seoTitle: v.seoTitle.trim(),
    seoDescription: v.seoDescription.trim(),
    ogImage: v.ogImage.trim(),
    noindex: !!v.noindex,
    sections: v.sections.map(sectionToInput),
  };
}

/** "sections[2].items[0].title" -> "sections.2.items.0.title" */
export const toFieldPath = (serverPath: string) => serverPath.replace(/\[(\d+)\]/g, '.$1');

const TOP_FIELDS = ['title', 'site', 'slug', 'status', 'seoTitle', 'seoDescription', 'ogImage', 'noindex', 'sections'];

/**
 * Map server `details` onto the form. Returns the section indexes that got an
 * error (so the editor can expand them), or null when nothing was applied.
 */
export function applyPageServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>): { sections: number[] } | null {
  if (!(err instanceof ApiError) || !err.details) return null;
  const sections = new Set<number>();
  let applied = false;
  for (const [key, message] of Object.entries(err.details)) {
    const path = toFieldPath(key);
    if (!TOP_FIELDS.includes(path.split('.')[0])) continue;
    const m = /^sections\.(\d+)/.exec(path);
    if (m) sections.add(Number(m[1]));
    // A whole-section error (e.g. unknown type) has no input; attach it to the section's id.
    const target = /^sections\.\d+$/.test(path) ? `${path}.id` : path;
    setError(target as Path<T>, { type: 'server', message });
    applied = true;
  }
  return applied ? { sections: [...sections] } : null;
}
