import * as yup from 'yup';
import { seoFieldShape } from './seoSchema.js';
import { sanitizePostHtml, sanitizePageHtml, plainText } from './sanitize.js';

// ---------------------------------------------------------------------------
// Page builder contract. A page is an ordered list of typed sections; every
// type has its own field schema. Shared with the admin (cms/admin/src/pages/
// pages/sections.ts) and the renderer (cms/blog/src/components/sections/).
// ---------------------------------------------------------------------------

export const SECTION_TYPES = ['hero', 'richText', 'imageText', 'cards', 'stats', 'cta', 'faq', 'gallery', 'video', 'html'] as const;
export const SITES = ['main', 'shop'] as const;
export type SiteKey = (typeof SITES)[number];
export type SectionType = (typeof SECTION_TYPES)[number];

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
    .max(1000)
    .default('')
    .test('href', 'Use a path like /contact-us/ or a full https:// link', (v) => !v || HREF.test(v));
const img = () =>
  yup
    .string()
    .trim()
    .max(1000)
    .default('')
    .test('img', 'Upload an image or use a full https:// link', (v) => !v || IMG.test(v));
const html = (max = 200_000) => yup.string().default('').max(max, 'Content is too large');
const oneOf = <T extends string>(vals: readonly T[], def: T) => yup.string().oneOf([...vals]).default(def);
const columns = () => yup.number().oneOf([2, 3, 4]).default(3);

/** A button: label + link fields. withPairs() makes each one require the other. */
const linkPair = (label: string, link: string) => ({ [label]: text(40), [link]: href() });

const withPairs = <S extends yup.AnyObjectSchema>(schema: S, pairs: Array<[string, string]>) =>
  schema.test('pairs', 'Complete the button', function (v) {
    const value = (v ?? {}) as Record<string, string>;
    for (const [label, link] of pairs) {
      if (value[link] && !value[label]) return this.createError({ path: `${this.path ? this.path + '.' : ''}${label}`, message: 'Add the button text' });
      if (value[label] && !value[link]) return this.createError({ path: `${this.path ? this.path + '.' : ''}${link}`, message: 'Add where the button goes' });
    }
    return true;
  });

const base = {
  id: yup.string().trim().max(40).required(),
  hidden: yup.boolean().default(false),
  background: oneOf(['white', 'muted', 'navy'] as const, 'white'),
  anchor: yup
    .string()
    .trim()
    .lowercase()
    .max(40)
    .default('')
    .test('anchor', 'Use lowercase letters, numbers and hyphens', (v) => !v || /^[a-z][a-z0-9-]*$/.test(v)),
};

const shapes: Record<SectionType, yup.ObjectSchema<yup.AnyObject>> = {
  hero: withPairs(yup.object({
    ...base,
    eyebrow: text(60),
    heading: reqText(160, 'Add a heading'),
    subheading: text(400),
    image: img(),
    imageAlt: text(200),
    align: oneOf(['left', 'center'] as const, 'left'),
    ...linkPair('primaryLabel', 'primaryHref'),
    ...linkPair('secondaryLabel', 'secondaryHref'),
  }), [['primaryLabel', 'primaryHref'], ['secondaryLabel', 'secondaryHref']] as Array<[string, string]>),
  richText: yup.object({
    ...base,
    heading: text(160),
    body: html().test('body', 'Add some content', (v) => !!plainText(v ?? '').trim() || /<(img|iframe)/i.test(v ?? '')),
    width: oneOf(['narrow', 'wide'] as const, 'narrow'),
  }),
  imageText: withPairs(yup.object({
    ...base,
    eyebrow: text(60),
    heading: reqText(160, 'Add a heading'),
    body: html(),
    image: img().required('Add an image'),
    imageAlt: text(200),
    imagePosition: oneOf(['left', 'right'] as const, 'right'),
    ...linkPair('ctaLabel', 'ctaHref'),
  }), [['ctaLabel', 'ctaHref']] as Array<[string, string]>),
  cards: yup.object({
    ...base,
    eyebrow: text(60),
    heading: text(160),
    intro: text(400),
    columns: columns(),
    items: yup
      .array(
        withPairs(yup.object({
          title: reqText(120, 'Add a card title'),
          text: text(400),
          image: img(),
          imageAlt: text(200),
          ...linkPair('linkLabel', 'href'),
        }), [['linkLabel', 'href']] as Array<[string, string]>),
      )
      .min(1, 'Add at least one card')
      .max(12, 'Use at most 12 cards')
      .default([]),
  }),
  stats: yup.object({
    ...base,
    heading: text(160),
    items: yup
      .array(yup.object({ value: reqText(20, 'Add a value'), label: reqText(80, 'Add a label') }))
      .min(1, 'Add at least one figure')
      .max(6, 'Use at most 6 figures')
      .default([]),
  }),
  cta: withPairs(yup.object({
    ...base,
    heading: reqText(160, 'Add a heading'),
    text: text(400),
    ...linkPair('primaryLabel', 'primaryHref'),
    ...linkPair('secondaryLabel', 'secondaryHref'),
  }), [['primaryLabel', 'primaryHref'], ['secondaryLabel', 'secondaryHref']] as Array<[string, string]>),
  faq: yup.object({
    ...base,
    heading: text(160),
    intro: text(400),
    items: yup
      .array(yup.object({ question: reqText(200, 'Add the question'), answer: reqText(2000, 'Add the answer') }))
      .min(1, 'Add at least one question')
      .max(30, 'Use at most 30 questions')
      .default([]),
  }),
  gallery: yup.object({
    ...base,
    heading: text(160),
    columns: columns(),
    items: yup
      .array(yup.object({ src: img().required('Add an image'), alt: text(200), caption: text(200) }))
      .min(1, 'Add at least one image')
      .max(24, 'Use at most 24 images')
      .default([]),
  }),
  // Imported from a built-in page (routes/pages.ts, import). Locked = interactive
  // (form, widget, script): always rendered from the live original, never edited.
  html: yup.object({
    ...base,
    label: text(160),
    html: yup.string().default('').max(1_000_000, 'This section is too large'),
    locked: yup.boolean().default(false),
    signature: yup.string().max(400).default(''),
  }),
  video: yup.object({
    ...base,
    heading: text(160),
    url: yup
      .string()
      .trim()
      .required('Add a YouTube or Vimeo link')
      .test('video', 'Use a YouTube or Vimeo link', (v) => !!v && !!videoEmbedUrl(v)),
    caption: text(300),
  }),
};

/** Field schemas per section type (read-only; lib/ai.ts describes them to the model). */
export const SECTION_SHAPES: Readonly<Record<SectionType, yup.ObjectSchema<yup.AnyObject>>> = shapes;

/** YouTube / Vimeo share or watch URL -> privacy-friendly embed URL, or null. */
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
  if (!SECTION_TYPES.includes(type)) {
    return yup.object({ type: yup.string().oneOf([...SECTION_TYPES], 'Unknown section type').required() });
  }
  return shapes[type].shape({ type: yup.string().oneOf([type]).required() });
});

export const pageSchema = yup.object({
  title: yup.string().trim().required('Title is required').max(160, 'Keep the title under 160 characters'),
  slug: yup
    .string()
    .trim()
    .lowercase()
    .transform((v: string) => (v ?? '').replace(/^\/+|\/+$/g, ''))
    .default('')
    .max(160, 'Keep the URL under 160 characters')
    // '' is the site's home page.
    .test('slug', 'Use lowercase words with hyphens, and / between levels (e.g. services/yard-signs)', (v) => !v || PAGE_PATH.test(v))
    .test('reserved', 'This address belongs to another part of the site', (v) => !v || !RESERVED_ROOTS.includes(v.split('/')[0])),
  site: yup.string().oneOf([...SITES], 'Pick a website').default('main'),
  status: yup.string().oneOf(['draft', 'published'] as const).default('draft'),
  ...seoFieldShape,
  sections: yup.array(sectionSchema as unknown as yup.AnyObjectSchema).max(80, 'Use at most 80 sections').default([]),
});

export type PageInput = yup.InferType<typeof pageSchema>;
type AnySection = Record<string, unknown> & { type: SectionType };

/**
 * Rich-text and imported HTML are rendered as-is, so they are cleaned on every save.
 * Locked (interactive) imported sections cannot be created or changed by the client:
 * their stored copy from the import is kept, and unknown locked sections are dropped.
 */
export const cleanSections = (sections: unknown[], previous: unknown[] = []): AnySection[] => {
  const before = new Map((previous as AnySection[]).map((s) => [String(s.id), s]));
  return (sections as AnySection[]).flatMap((s) => {
    const out = { ...s };
    if (out.type === 'html') {
      const old = before.get(String(out.id));
      if (old?.type === 'html' && old.locked) return [{ ...out, locked: true, html: old.html, signature: old.signature }];
      if (out.locked) return [];
      out.html = sanitizePageHtml(String(out.html ?? ''));
      return [out];
    }
    if (typeof out.body === 'string') out.body = sanitizePostHtml(out.body);
    return [out];
  });
};
