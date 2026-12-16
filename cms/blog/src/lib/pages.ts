// Builder pages (cms/server/src/lib/pageSchema.ts). The server validates and
// sanitizes every field before it reaches the renderer.
export interface Button {
  label: string;
  href: string;
}

interface Base {
  id: string;
  background: 'white' | 'muted' | 'navy';
  anchor: string;
  /** Set only when rendering for the CMS live editor: adds data-pf-* field markers. */
  editor?: boolean;
}

export type Section =
  | (Base & {
      type: 'hero';
      eyebrow: string;
      heading: string;
      subheading: string;
      image: string;
      imageAlt: string;
      align: 'left' | 'center';
      primaryLabel: string;
      primaryHref: string;
      secondaryLabel: string;
      secondaryHref: string;
    })
  | (Base & { type: 'richText'; heading: string; body: string; width: 'narrow' | 'wide' })
  | (Base & {
      type: 'imageText';
      eyebrow: string;
      heading: string;
      body: string;
      image: string;
      imageAlt: string;
      imagePosition: 'left' | 'right';
      ctaLabel: string;
      ctaHref: string;
    })
  | (Base & {
      type: 'cards';
      eyebrow: string;
      heading: string;
      intro: string;
      columns: 2 | 3 | 4;
      items: { title: string; text: string; image: string; imageAlt: string; linkLabel: string; href: string }[];
    })
  | (Base & { type: 'stats'; heading: string; items: { value: string; label: string }[] })
  | (Base & {
      type: 'cta';
      heading: string;
      text: string;
      primaryLabel: string;
      primaryHref: string;
      secondaryLabel: string;
      secondaryHref: string;
    })
  | (Base & { type: 'faq'; heading: string; intro: string; items: { question: string; answer: string }[] })
  | (Base & { type: 'gallery'; heading: string; columns: 2 | 3 | 4; items: { src: string; alt: string; caption: string }[] })
  | (Base & { type: 'video'; heading: string; url: string; embedUrl: string | null; caption: string });

export interface CmsPage {
  id: string;
  title: string;
  slug: string;
  path: string;
  status: 'draft' | 'published';
  seoTitle: string;
  seoDescription: string;
  ogImage: string;
  noindex: boolean;
  sections: Section[];
  updatedAt: string;
  publishedAt: string | null;
}

export const button = (label?: string, href?: string): Button | undefined =>
  label && href ? { label, href } : undefined;

/** True for links that leave print-fast.com (open in a new tab). */
export const isExternal = (href: string) => /^https?:\/\//i.test(href) && !/^https?:\/\/(www\.)?print-fast\.com/i.test(href);

export const gridCols: Record<number, string> = {
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-2 lg:grid-cols-3',
  4: 'sm:grid-cols-2 lg:grid-cols-4',
};
