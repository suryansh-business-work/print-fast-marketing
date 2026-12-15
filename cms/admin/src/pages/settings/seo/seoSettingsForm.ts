import * as yup from 'yup';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '../../../api/client';
import { ORG_TYPES, type SeoSettings, type TrackingSettings } from '../../../types';

// Client mirror of cms/server/src/lib/seoSchema.ts (site-wide SEO & GEO, tracking).

const URLISH = /^(\/(?!\/)|https?:\/\/)/i;
const str = (max: number, msg?: string) => yup.string().defined().max(max, msg ?? `Keep this under ${max} characters`);
const urlish = (msg: string) => str(1000).test('url', msg, (v) => !v || !v.trim() || URLISH.test(v.trim()));
const list = (max: number, item: yup.StringSchema<string>) => yup.array(item).defined().max(max, `Use at most ${max} entries`);

export const isHttpsUrl = (v: string) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v);
export const OPENING_HOURS = /^(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?(,(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?)*( \d{2}:\d{2}-\d{2}:\d{2})?$/;

const coord = (min: number, max: number) =>
  yup
    .number()
    .nullable()
    .defined()
    .transform((v, orig) => (orig === '' || orig === null || orig === undefined || Number.isNaN(v) ? null : v))
    .typeError('Enter a number')
    .min(min, `Must be between ${min} and ${max}`)
    .max(max, `Must be between ${min} and ${max}`);

export const seoSettingsSchema = yup.object({
  enabled: yup.boolean().defined(),
  siteName: str(80).trim().required('Enter the site name'),
  titleTemplate: str(80).test('tpl', 'Include %s where the page title goes', (v) => !v || v.includes('%s')),
  defaultDescription: str(200),
  defaultOgImage: urlish('Upload an image or use a full https:// link'),
  twitterHandle: str(40).test('handle', 'Use the form @handle', (v) => !v || /^@\w{1,30}$/.test(v.trim())),
  locale: str(10).test('locale', 'Use a locale like en_US', (v) => !v || /^[a-z]{2}_[A-Z]{2}$/.test(v.trim())),
  organization: yup.object({
    type: yup.mixed<(typeof ORG_TYPES)[number]>().oneOf([...ORG_TYPES]).defined(),
    name: str(120),
    legalName: str(160),
    url: urlish('Use a full https:// link'),
    logo: urlish('Upload an image or use a full https:// link'),
    description: str(500),
    phone: str(40),
    email: str(160).test('email', 'Enter a valid email', (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())),
    foundingDate: str(10).test('date', 'Use YYYY or YYYY-MM-DD', (v) => !v || /^\d{4}(-\d{2}-\d{2})?$/.test(v.trim())),
    priceRange: str(20),
    sameAs: list(20, yup.string().defined().max(500).test('url', 'Use full https:// links', (v) => isHttpsUrl(v ?? ''))),
    areaServed: list(50, yup.string().defined().max(120)),
    openingHours: list(14, yup.string().defined().max(60)),
    address: yup.object({
      street: str(200),
      city: str(100),
      region: str(100),
      postalCode: str(20),
      country: str(60),
    }),
    geo: yup.object({ lat: coord(-90, 90), lng: coord(-180, 180) }),
  }),
  geoMeta: yup.object({
    enabled: yup.boolean().defined(),
    region: str(10).test('region', 'Use a code like US-OH', (v) => !v || /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(v.trim())),
    placename: str(120),
  }),
  verification: yup.object({
    google: str(200),
    bing: str(200),
    yandex: str(200),
    pinterest: str(200),
    facebook: str(200),
  }),
  robots: yup.object({
    allowAiCrawlers: yup.boolean().defined(),
    disallow: list(50, yup.string().defined().max(200).matches(/^\//, 'Paths start with /')),
    extra: yup.string().defined().max(5000, 'Keep this under 5000 characters'),
  }),
  llms: yup.object({
    enabled: yup.boolean().defined(),
    summary: str(1000),
    extra: yup.string().defined().max(20_000, 'Keep this under 20000 characters'),
  }),
}) as yup.ObjectSchema<SeoSettings>;

export const SEO_SETTINGS_DEFAULTS: SeoSettings = {
  enabled: true,
  siteName: 'PrintFast Marketing',
  titleTemplate: '%s · PrintFast Marketing',
  defaultDescription: '',
  defaultOgImage: '',
  twitterHandle: '',
  locale: 'en_US',
  organization: {
    type: 'Organization',
    name: '',
    legalName: '',
    url: '',
    logo: '',
    description: '',
    phone: '',
    email: '',
    foundingDate: '',
    priceRange: '',
    sameAs: [],
    areaServed: [],
    openingHours: [],
    address: { street: '', city: '', region: '', postalCode: '', country: '' },
    geo: { lat: null, lng: null },
  },
  geoMeta: { enabled: false, region: '', placename: '' },
  verification: { google: '', bing: '', yandex: '', pinterest: '', facebook: '' },
  robots: { allowAiCrawlers: true, disallow: ['/404', '/api/', '/admin/'], extra: 'Disallow: /*?*utm_' },
  llms: { enabled: true, summary: '', extra: '' },
};

/** Deep-merge whatever the server sent over the defaults so every input is controlled. */
export function mergeDefaults<T>(defaults: T, src: unknown): T {
  if (src === null || src === undefined) return defaults;
  if (Array.isArray(defaults)) return (Array.isArray(src) ? src : defaults) as T;
  if (typeof defaults === 'object' && defaults !== null) {
    if (typeof src !== 'object' || Array.isArray(src)) return defaults;
    const out: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
    for (const [k, d] of Object.entries(defaults as Record<string, unknown>)) {
      out[k] = mergeDefaults(d, (src as Record<string, unknown>)[k]);
    }
    return out as T;
  }
  if (typeof defaults === 'number' || defaults === null) return (typeof src === 'number' ? src : defaults) as T;
  return (typeof src === typeof defaults ? src : defaults) as T;
}

/** Trim every string (arrays too) before saving. */
export function deepTrim<T>(v: T): T {
  if (typeof v === 'string') return v.trim() as T;
  if (Array.isArray(v)) return v.map((x) => deepTrim(x)).filter((x) => x !== '') as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepTrim(x)])) as T;
  return v;
}

/** Server `details` ("organization.sameAs[2]") onto nested fields. */
export function applyNestedServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>): boolean {
  if (!(err instanceof ApiError) || !err.details) return false;
  let applied = false;
  for (const [key, message] of Object.entries(err.details)) {
    const path = key.replace(/\[(\d+)\]/g, '.$1');
    setError(path as Path<T>, { type: 'server', message }, { shouldFocus: !applied });
    applied = true;
  }
  return applied;
}

// ---------------------------------------------------------------------------
// Tracking & pixels
// ---------------------------------------------------------------------------

const id = (re: RegExp, msg: string) => str(40).test('id', msg, (v) => !v || re.test(v.trim()));

export const TRACKING_IDS = {
  ga4Id: { re: /^G-[A-Z0-9]{4,15}$/, msg: 'Use a GA4 ID like G-XXXXXXX' },
  gtmId: { re: /^GTM-[A-Z0-9]{4,10}$/, msg: 'Use a container ID like GTM-XXXXXX' },
  googleAdsId: { re: /^AW-\d{6,15}$/, msg: 'Use an ID like AW-123456789' },
  metaPixelId: { re: /^\d{6,20}$/, msg: 'The Meta Pixel ID is a number' },
  openaiPixelId: { re: /^[A-Za-z0-9_-]{6,40}$/, msg: 'Paste the pixel ID from OpenAI Ads' },
  linkedinPartnerId: { re: /^\d{3,12}$/, msg: 'The LinkedIn partner ID is a number' },
} as const;

export const snippetSchema = yup.object({
  id: yup.string().defined().max(40),
  name: yup.string().defined().trim().required('Name the snippet').max(80, 'Keep the name under 80 characters'),
  category: yup.mixed<'necessary' | 'analytics' | 'marketing'>().oneOf(['necessary', 'analytics', 'marketing']).defined(),
  placement: yup.mixed<'head' | 'bodyEnd'>().oneOf(['head', 'bodyEnd']).defined(),
  html: yup.string().defined().trim().required('Paste the code').max(20_000, 'Keep the snippet under 20000 characters'),
  enabled: yup.boolean().defined(),
});

export const trackingSchema = yup.object({
  ga4Id: id(TRACKING_IDS.ga4Id.re, TRACKING_IDS.ga4Id.msg),
  gtmId: id(TRACKING_IDS.gtmId.re, TRACKING_IDS.gtmId.msg),
  googleAdsId: id(TRACKING_IDS.googleAdsId.re, TRACKING_IDS.googleAdsId.msg),
  metaPixelId: id(TRACKING_IDS.metaPixelId.re, TRACKING_IDS.metaPixelId.msg),
  openaiPixelId: id(TRACKING_IDS.openaiPixelId.re, TRACKING_IDS.openaiPixelId.msg),
  linkedinPartnerId: id(TRACKING_IDS.linkedinPartnerId.re, TRACKING_IDS.linkedinPartnerId.msg),
  snippets: yup.array(snippetSchema).defined().max(30, 'Use at most 30 snippets'),
}) as yup.ObjectSchema<TrackingSettings>;

export const TRACKING_DEFAULTS: TrackingSettings = {
  ga4Id: '',
  gtmId: '',
  googleAdsId: '',
  metaPixelId: '',
  openaiPixelId: '',
  linkedinPartnerId: '',
  snippets: [],
};

export const newSnippetId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
