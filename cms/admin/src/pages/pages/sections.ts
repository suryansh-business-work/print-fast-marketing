// Page builder section catalogue. Mirrors cms/server/src/lib/pageSchema.ts:
// keep the types, fields, limits and defaults in step with the server.

export const SECTION_TYPES = ['hero', 'richText', 'imageText', 'cards', 'stats', 'cta', 'faq', 'gallery', 'video', 'html'] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

/** Types offered in "Add section". 'html' only comes from importing a built-in page. */
export const ADDABLE_TYPES: SectionType[] = ['hero', 'richText', 'imageText', 'cards', 'stats', 'cta', 'faq', 'gallery', 'video'];

export type Background = 'white' | 'muted' | 'navy';

export const BACKGROUNDS: { value: Background; label: string }[] = [
  { value: 'white', label: 'White' },
  { value: 'muted', label: 'Light grey' },
  { value: 'navy', label: 'Navy' },
];

/** One repeater row. Each section type uses only some of these fields. */
export interface SectionItem {
  // cards
  title?: string;
  text?: string;
  image?: string;
  imageAlt?: string;
  linkLabel?: string;
  href?: string;
  // stats
  value?: string;
  label?: string;
  // faq
  question?: string;
  answer?: string;
  // gallery
  src?: string;
  alt?: string;
  caption?: string;
}

/** Form shape of one section: the common fields plus every type's fields (optional). */
export interface SectionForm {
  id: string;
  type: SectionType;
  hidden: boolean;
  background: Background;
  anchor: string;
  eyebrow?: string;
  heading?: string;
  subheading?: string;
  intro?: string;
  text?: string;
  body?: string;
  image?: string;
  imageAlt?: string;
  align?: 'left' | 'center';
  width?: 'narrow' | 'wide';
  imagePosition?: 'left' | 'right';
  columns?: number;
  primaryLabel?: string;
  primaryHref?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
  ctaLabel?: string;
  ctaHref?: string;
  url?: string;
  caption?: string;
  items?: SectionItem[];
  // html (imported from a built-in page)
  label?: string;
  html?: string;
  locked?: boolean;
  signature?: string;
}

export const BASE_FIELDS = ['id', 'type', 'hidden', 'background', 'anchor'] as const;

/** Fields (besides the base ones) each type stores; anything else is dropped on save. */
export const TYPE_FIELDS: Record<SectionType, (keyof SectionForm)[]> = {
  hero: ['eyebrow', 'heading', 'subheading', 'image', 'imageAlt', 'align', 'primaryLabel', 'primaryHref', 'secondaryLabel', 'secondaryHref'],
  richText: ['heading', 'body', 'width'],
  imageText: ['eyebrow', 'heading', 'body', 'image', 'imageAlt', 'imagePosition', 'ctaLabel', 'ctaHref'],
  cards: ['eyebrow', 'heading', 'intro', 'columns', 'items'],
  stats: ['heading', 'items'],
  cta: ['heading', 'text', 'primaryLabel', 'primaryHref', 'secondaryLabel', 'secondaryHref'],
  faq: ['heading', 'intro', 'items'],
  gallery: ['heading', 'columns', 'items'],
  video: ['heading', 'url', 'caption'],
  html: ['label', 'html', 'locked', 'signature'],
};

export const ITEM_FIELDS: Partial<Record<SectionType, (keyof SectionItem)[]>> = {
  cards: ['title', 'text', 'image', 'imageAlt', 'linkLabel', 'href'],
  stats: ['value', 'label'],
  faq: ['question', 'answer'],
  gallery: ['src', 'alt', 'caption'],
};

/** Repeater limits (server: .min/.max). */
export const ITEM_LIMITS: Partial<Record<SectionType, { min: number; max: number; noun: string; plural: string }>> = {
  cards: { min: 1, max: 12, noun: 'card', plural: 'cards' },
  stats: { min: 1, max: 6, noun: 'figure', plural: 'figures' },
  faq: { min: 1, max: 30, noun: 'question', plural: 'questions' },
  gallery: { min: 1, max: 24, noun: 'image', plural: 'images' },
};

export const MAX_SECTIONS = 80;

export const LIMITS = {
  eyebrow: 60,
  heading: 160,
  subheading: 400,
  intro: 400,
  text: 400,
  alt: 200,
  buttonLabel: 40,
  link: 1000,
  cardTitle: 120,
  cardText: 400,
  statValue: 20,
  statLabel: 80,
  question: 200,
  answer: 2000,
  caption: 200,
  videoCaption: 300,
  anchor: 40,
} as const;

export const emptyItem = (type: SectionType): SectionItem => {
  const out: SectionItem = {};
  for (const f of ITEM_FIELDS[type] ?? []) out[f] = '';
  return out;
};

/** Short random id for a section (server allows up to 40 chars). */
export function newSectionId(): string {
  try {
    return crypto.randomUUID().slice(0, 8);
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

/** A fresh section of the given type with the server's defaults. */
export function newSection(type: SectionType): SectionForm {
  const base: SectionForm = { id: newSectionId(), type, hidden: false, background: 'white', anchor: '' };
  switch (type) {
    case 'hero':
      return { ...base, eyebrow: '', heading: '', subheading: '', image: '', imageAlt: '', align: 'left', primaryLabel: '', primaryHref: '', secondaryLabel: '', secondaryHref: '' };
    case 'richText':
      return { ...base, heading: '', body: '', width: 'narrow' };
    case 'imageText':
      return { ...base, eyebrow: '', heading: '', body: '', image: '', imageAlt: '', imagePosition: 'right', ctaLabel: '', ctaHref: '' };
    case 'cards':
      return { ...base, eyebrow: '', heading: '', intro: '', columns: 3, items: [emptyItem('cards')] };
    case 'stats':
      return { ...base, background: 'muted', heading: '', items: [emptyItem('stats'), emptyItem('stats'), emptyItem('stats')] };
    case 'cta':
      return { ...base, background: 'navy', heading: '', text: '', primaryLabel: '', primaryHref: '', secondaryLabel: '', secondaryHref: '' };
    case 'faq':
      return { ...base, heading: 'Frequently asked questions', intro: '', items: [emptyItem('faq')] };
    case 'gallery':
      return { ...base, heading: '', columns: 3, items: [emptyItem('gallery')] };
    case 'video':
      return { ...base, heading: '', url: '', caption: '' };
    case 'html':
      return { ...base, label: '', html: '', locked: false, signature: '' };
  }
}

/** Fill in any field a stored section is missing so every input is controlled. */
export function normalizeSection(raw: Record<string, unknown>): SectionForm | null {
  const type = raw.type as SectionType;
  if (!SECTION_TYPES.includes(type)) return null;
  const fresh = newSection(type);
  const out: Record<string, unknown> = { ...fresh, background: 'white' };
  for (const key of [...BASE_FIELDS, ...TYPE_FIELDS[type]]) {
    if (raw[key] !== undefined && raw[key] !== null) out[key] = raw[key];
  }
  if (typeof out.id !== 'string' || !out.id) out.id = newSectionId();
  if (Array.isArray(raw.items)) {
    out.items = (raw.items as Record<string, unknown>[]).map((item) => {
      const row = emptyItem(type) as Record<string, unknown>;
      for (const f of ITEM_FIELDS[type] ?? []) if (typeof item?.[f] === 'string') row[f] = item[f];
      return row;
    });
  }
  return out as unknown as SectionForm;
}

/** Only the fields the server stores for this type. */
export function sectionToInput(s: SectionForm): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: s.id,
    type: s.type,
    hidden: !!s.hidden,
    background: s.background,
    anchor: (s.anchor ?? '').trim().toLowerCase(),
  };
  for (const key of TYPE_FIELDS[s.type]) {
    const v = s[key];
    if (key === 'items') {
      out.items = (s.items ?? []).map((item) => {
        const row: Record<string, string> = {};
        for (const f of ITEM_FIELDS[s.type] ?? []) row[f] = (item[f] ?? '').trim();
        return row;
      });
    } else if (key === 'body') {
      out.body = v ?? '';
    } else if (typeof v === 'string') {
      out[key] = v.trim();
    } else if (v !== undefined) {
      out[key] = v;
    }
  }
  return out;
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** One-line summary for the collapsed section header. */
export function sectionSummary(s: Partial<SectionForm> | undefined): string {
  if (!s) return '';
  if (s.type === 'html') return s.locked ? 'Interactive section from the original page' : textOf(s.html ?? '').slice(0, 80);
  if (s.heading?.trim()) return s.heading.trim();
  if (s.type === 'richText' && s.body) return textOf(s.body).slice(0, 80);
  if (s.type === 'video' && s.url) return s.url;
  const n = s.items?.length ?? 0;
  const lim = s.type ? ITEM_LIMITS[s.type] : undefined;
  if (lim && n) return `${n} ${n === 1 ? lim.noun : lim.plural}`;
  return '';
}
