import * as yup from 'yup';
import type { SeoFields } from '../../types';

// Client mirror of the per-URL SEO rules in cms/server/src/lib/seoSchema.ts.

export const SEO_LIMITS = {
  seoTitle: 70,
  seoDescription: 200,
  seoKeywords: 300,
  ogTitle: 95,
  ogDescription: 200,
  schemaJson: 20_000,
} as const;

/** Soft targets: outside these Google tends to rewrite or cut the text. */
export const SEO_SOFT = {
  title: { min: 30, max: 60 },
  description: { min: 70, max: 160 },
} as const;

export const SEO_KEYS: (keyof SeoFields)[] = [
  'seoTitle',
  'seoDescription',
  'seoKeywords',
  'canonical',
  'ogTitle',
  'ogDescription',
  'ogImage',
  'noindex',
  'nofollow',
  'schemaJson',
];

const URLISH = /^(\/(?!\/)|https?:\/\/)/i;

const text = (max: number, msg?: string) => yup.string().defined().max(max, msg ?? `Keep this under ${max} characters`);
const urlish = (msg: string) =>
  yup
    .string()
    .defined()
    .max(1000, 'This link is too long')
    .test('url', msg, (v) => !v || !v.trim() || URLISH.test(v.trim()));

/** '' when fine, otherwise a message. Shared by the schema and the inline checker. */
export function jsonProblem(value: string): string {
  if (!value || !value.trim()) return '';
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null) return 'Structured data must be a JSON object { … } or a list [ … ]';
    return '';
  } catch (err) {
    const msg = err instanceof Error ? err.message.replace(/^JSON\.parse: /, '') : '';
    return `Not valid JSON${msg ? `: ${msg}` : ''}`;
  }
}

export const seoShape = {
  seoTitle: text(SEO_LIMITS.seoTitle, `Keep the SEO title under ${SEO_LIMITS.seoTitle} characters`),
  seoDescription: text(SEO_LIMITS.seoDescription, `Keep the description under ${SEO_LIMITS.seoDescription} characters`),
  seoKeywords: text(SEO_LIMITS.seoKeywords),
  canonical: urlish('Use a full https:// link or a path like /about-us/'),
  ogTitle: text(SEO_LIMITS.ogTitle),
  ogDescription: text(SEO_LIMITS.ogDescription),
  ogImage: urlish('Upload an image or use a full https:// link'),
  noindex: yup.boolean().defined(),
  nofollow: yup.boolean().defined(),
  schemaJson: yup
    .string()
    .defined()
    .max(SEO_LIMITS.schemaJson, 'Structured data is too large (20,000 characters at most)')
    .test('json', function (v) {
      const problem = jsonProblem(v ?? '');
      return problem ? this.createError({ message: problem }) : true;
    }),
};

export const seoSchema: yup.ObjectSchema<SeoFields> = yup.object(seoShape);

export function emptySeo(): SeoFields {
  return { seoTitle: '', seoDescription: '', seoKeywords: '', canonical: '', ogTitle: '', ogDescription: '', ogImage: '', noindex: false, nofollow: false, schemaJson: '' };
}

/** API object (any SEO-carrying record) -> form values, filling gaps. */
export function seoFromApi(src: Partial<SeoFields> | null | undefined): SeoFields {
  const s = src ?? {};
  return {
    seoTitle: s.seoTitle ?? '',
    seoDescription: s.seoDescription ?? '',
    seoKeywords: s.seoKeywords ?? '',
    canonical: s.canonical ?? '',
    ogTitle: s.ogTitle ?? '',
    ogDescription: s.ogDescription ?? '',
    ogImage: s.ogImage ?? '',
    noindex: !!s.noindex,
    nofollow: !!s.nofollow,
    schemaJson: s.schemaJson ?? '',
  };
}

/** Form values -> API input (trimmed; keywords tidied to "a, b, c"). */
export function seoToInput(v: SeoFields): SeoFields {
  return {
    seoTitle: v.seoTitle.trim(),
    seoDescription: v.seoDescription.trim(),
    seoKeywords: v.seoKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean)
      .join(', '),
    canonical: v.canonical.trim(),
    ogTitle: v.ogTitle.trim(),
    ogDescription: v.ogDescription.trim(),
    ogImage: v.ogImage.trim(),
    noindex: !!v.noindex,
    nofollow: !!v.nofollow,
    schemaJson: v.schemaJson.trim(),
  };
}

/** Google cuts titles at ~600px (≈60 chars) and snippets at ~160 chars, on a word boundary. */
export function truncateLikeGoogle(value: string, max: number): string {
  const v = value.replace(/\s+/g, ' ').trim();
  if (v.length <= max) return v;
  const cut = v.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, '')} …`;
}
