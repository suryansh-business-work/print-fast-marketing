import * as yup from 'yup';

// ---------------------------------------------------------------------------
// Per-URL SEO: shared by builder pages, blog posts and URL overrides.
// ---------------------------------------------------------------------------
const URLISH = /^(\/(?!\/)|https?:\/\/)/i;
const str = (max: number, msg?: string) => yup.string().trim().max(max, msg ?? `Keep this under ${max} characters`).default('');
const urlish = (msg: string) => str(1000).test('url', msg, (v) => !v || URLISH.test(v));

const jsonText = () =>
  yup
    .string()
    .default('')
    .max(20_000, 'Structured data is too large')
    .test('json', 'Enter valid JSON (an object or a list)', (v) => {
      if (!v || !v.trim()) return true;
      try {
        const parsed = JSON.parse(v);
        return typeof parsed === 'object' && parsed !== null;
      } catch {
        return false;
      }
    });

export const seoFieldShape = {
  seoTitle: str(70, 'Keep the SEO title under 70 characters'),
  seoDescription: str(200, 'Keep the description under 200 characters'),
  seoKeywords: str(300),
  canonical: urlish('Use a full https:// link or a path like /about-us/'),
  ogTitle: str(95),
  ogDescription: str(200),
  ogImage: urlish('Upload an image or use a full https:// link'),
  noindex: yup.boolean().default(false),
  nofollow: yup.boolean().default(false),
  schemaJson: jsonText(),
};
export const SEO_FIELD_KEYS = Object.keys(seoFieldShape) as Array<keyof typeof seoFieldShape>;
export type SeoFields = yup.InferType<yup.ObjectSchema<{ [K in keyof typeof seoFieldShape]: yup.InferType<(typeof seoFieldShape)[K]> }>>;

export const pickSeo = (src: Record<string, unknown> | null | undefined): Partial<SeoFields> => {
  const out: Record<string, unknown> = {};
  for (const k of SEO_FIELD_KEYS) if (src && src[k] !== undefined && src[k] !== null) out[k] = src[k];
  return out as Partial<SeoFields>;
};

/** "/about-us" | "about-us/" -> "/about-us/"; "" -> "/". Query and hash dropped. */
export function normalizePath(p: string) {
  const clean = String(p ?? '').split(/[?#]/)[0].trim().replace(/\/{2,}/g, '/');
  const trimmed = clean.replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed.toLowerCase()}/` : '/';
}

// ---------------------------------------------------------------------------
// Global SEO & GEO settings
// ---------------------------------------------------------------------------
const list = (max: number, item: yup.StringSchema = yup.string().trim().max(300)) =>
  yup
    .array(item.required())
    .max(max)
    .default([])
    .transform((v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []));

const coord = (min: number, max: number) =>
  yup
    .number()
    .nullable()
    .default(null)
    .transform((v, orig) => (orig === '' || orig === null || Number.isNaN(v) ? null : v))
    .min(min, `Must be between ${min} and ${max}`)
    .max(max, `Must be between ${min} and ${max}`);

export const ORG_TYPES = ['Organization', 'LocalBusiness', 'ProfessionalService', 'Store'] as const;

export const seoSettingsSchema = yup.object({
  enabled: yup.boolean().default(true),
  siteName: str(80).default('PrintFast Digital Marketing'),
  titleTemplate: str(80)
    .default('%s · PrintFast Digital Marketing')
    .test('tpl', 'Include %s where the page title goes', (v) => !v || v.includes('%s')),
  defaultDescription: str(200),
  defaultOgImage: urlish('Upload an image or use a full https:// link'),
  twitterHandle: str(40).test('handle', 'Use the form @handle', (v) => !v || /^@\w{1,30}$/.test(v)),
  locale: str(10).default('en_US').test('locale', 'Use a locale like en_US', (v) => !v || /^[a-z]{2}_[A-Z]{2}$/.test(v)),
  organization: yup.object({
    type: yup.string().oneOf([...ORG_TYPES]).default('Organization'),
    name: str(120),
    legalName: str(160),
    url: urlish('Use a full https:// link'),
    logo: urlish('Upload an image or use a full https:// link'),
    description: str(500),
    phone: str(40),
    email: str(160).test('email', 'Enter a valid email', (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)),
    foundingDate: str(10).test('date', 'Use YYYY or YYYY-MM-DD', (v) => !v || /^\d{4}(-\d{2}-\d{2})?$/.test(v)),
    priceRange: str(20),
    sameAs: list(20, yup.string().trim().max(500).matches(/^https?:\/\//i, 'Use full https:// links')),
    areaServed: list(50, yup.string().trim().max(120)),
    openingHours: list(14, yup.string().trim().max(60)),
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
    enabled: yup.boolean().default(false),
    region: str(10).test('region', 'Use a code like US-OH', (v) => !v || /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(v)),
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
    allowAiCrawlers: yup.boolean().default(true),
    disallow: list(50, yup.string().trim().max(200).matches(/^\//, 'Paths start with /')),
    extra: yup.string().default('').max(5000, 'Keep this under 5000 characters'),
  }),
  llms: yup.object({
    enabled: yup.boolean().default(true),
    summary: str(1000),
    extra: yup.string().default('').max(20_000, 'Keep this under 20000 characters'),
  }),
});
export type SeoSettings = yup.InferType<typeof seoSettingsSchema>;

/** Starting values, matching what the static sites already publish. */
export const SEO_DEFAULTS: SeoSettings = seoSettingsSchema.cast({
  defaultDescription:
    'PrintFast is a U.S. home service marketing agency delivering SEO, Google Ads, social media, email marketing and websites for HVAC, plumbing, roofing, electrical and home service contractors.',
  organization: {
    type: 'Organization',
    name: 'PrintFast Digital Marketing',
    legalName: 'PrintFast',
    url: 'https://print-fast.com',
    logo: 'https://print-fast.com/logo/pf-bp-logo-light.png',
    phone: '800-810-4818',
    email: 'marketing@print-fast.com',
    openingHours: ['Mo-Fr 08:00-17:00'],
    areaServed: ['US'],
    address: { street: '315 Fourth Street', city: 'Lakewood', region: 'NJ', postalCode: '08701', country: 'US' },
    geo: { lat: 40.0957, lng: -74.2085 },
  },
  geoMeta: { enabled: true, region: 'US-NJ', placename: 'Lakewood, New Jersey' },
  robots: { allowAiCrawlers: true, disallow: ['/404', '/api/', '/admin/'], extra: 'Disallow: /*?*utm_' },
  llms: {
    enabled: true,
    summary:
      'PrintFast Marketing plans and runs marketing for home-service businesses across the US: direct mail (EDDM and targeted), print, SEO, paid ads, social media and websites.',
  },
}) as SeoSettings;

// ---------------------------------------------------------------------------
// Tracking & pixels (all consent-gated on the site)
// ---------------------------------------------------------------------------
export const SNIPPET_CATEGORIES = ['necessary', 'analytics', 'marketing'] as const;

const id = (re: RegExp, msg: string) => str(40).test('id', msg, (v) => !v || re.test(v));

export const trackingSchema = yup.object({
  ga4Id: id(/^G-[A-Z0-9]{4,15}$/, 'Use a GA4 ID like G-XXXXXXX'),
  gtmId: id(/^GTM-[A-Z0-9]{4,10}$/, 'Use a container ID like GTM-XXXXXX'),
  googleAdsId: id(/^AW-\d{6,15}$/, 'Use an ID like AW-123456789'),
  metaPixelId: id(/^\d{6,20}$/, 'The Meta Pixel ID is a number'),
  openaiPixelId: id(/^[A-Za-z0-9_-]{6,40}$/, 'Paste the pixel ID from OpenAI Ads'),
  linkedinPartnerId: id(/^\d{3,12}$/, 'The LinkedIn partner ID is a number'),
  snippets: yup
    .array(
      yup.object({
        id: yup.string().trim().max(40).required(),
        name: yup.string().trim().required('Name the snippet').max(80),
        category: yup.string().oneOf([...SNIPPET_CATEGORIES]).default('marketing'),
        placement: yup.string().oneOf(['head', 'bodyEnd'] as const).default('head'),
        html: yup.string().required('Paste the code').max(20_000, 'Keep the snippet under 20000 characters'),
        enabled: yup.boolean().default(true),
      }),
    )
    .max(30, 'Use at most 30 snippets')
    .default([]),
});
export type TrackingSettings = yup.InferType<typeof trackingSchema>;
export const TRACKING_DEFAULTS: TrackingSettings = trackingSchema.cast({}) as TrackingSettings;
