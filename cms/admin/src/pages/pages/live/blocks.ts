// Blocks offered in the live editor: one per builder section type (dropped as a
// real typed section, editable in the legacy editor too) plus plain HTML blocks
// (saved as custom HTML sections).

import { emptyItem, newSection, type SectionForm, type SectionItem, type SectionType } from '../sections';

export const SAMPLE_PREFIX = 'sample-';

/** Placeholder image for new sections (replace it by double-clicking the image). */
const PLACEHOLDER = (w: number, h: number) => `https://placehold.co/${w}x${h}/png?text=Choose+an+image`;

/** A valid, ready-to-edit section of each type. */
export function sampleSection(type: SectionType): SectionForm {
  const s = { ...newSection(type), id: `${SAMPLE_PREFIX}${type}` };
  switch (type) {
    case 'hero':
      return { ...s, eyebrow: 'New', heading: 'A clear headline for this page', subheading: 'One or two sentences that tell visitors what you offer and why it matters.', primaryLabel: 'Get a quote', primaryHref: '/contact-us/' };
    case 'richText':
      return { ...s, heading: 'Section heading', body: '<p>Write your text here. Select it to change the wording, add links or make words bold.</p>' };
    case 'imageText':
      return { ...s, eyebrow: 'Why us', heading: 'Tell your story next to a picture', body: '<p>Describe the product, service or idea. Double-click the image to choose another one.</p>', image: PLACEHOLDER(1200, 800), imageAlt: '', ctaLabel: 'Learn more', ctaHref: '/contact-us/' };
    case 'cards':
      return {
        ...s,
        heading: 'What we offer',
        intro: 'A short introduction to the cards below.',
        items: [1, 2, 3].map((n) => ({ ...emptyItem('cards'), title: `Card ${n}`, text: 'A sentence or two about this item.' })),
      };
    case 'stats':
      return {
        ...s,
        items: [
          { value: '24h', label: 'Turnaround' },
          { value: '5,000+', label: 'Happy customers' },
          { value: '4.9★', label: 'Average rating' },
        ],
      };
    case 'cta':
      return { ...s, heading: 'Ready to get started?', text: 'Tell us what you need and we will get back to you today.', primaryLabel: 'Contact us', primaryHref: '/contact-us/' };
    case 'faq':
      return {
        ...s,
        items: [
          { question: 'How long does it take?', answer: 'Most orders are ready in one business day.' },
          { question: 'Can I see a proof first?', answer: 'Yes. We send a digital proof before printing.' },
        ],
      };
    case 'gallery':
      return { ...s, heading: 'Gallery', items: [1, 2, 3].map(() => ({ src: PLACEHOLDER(800, 600), alt: '', caption: '' })) };
    case 'video':
      // No link yet: the section stays empty until one is added under Settings.
      return { ...s, heading: 'Watch the video' };
    default:
      return s;
  }
}

/** A new repeater row ("Add a card") with placeholder content, so the section stays valid. */
export function sampleItem(type: SectionType, n: number): SectionItem {
  switch (type) {
    case 'cards':
      return { ...emptyItem('cards'), title: `Card ${n}`, text: 'A sentence or two about this item.' };
    case 'stats':
      return { value: '100+', label: 'A key figure' };
    case 'faq':
      return { question: 'A new question?', answer: 'The answer.' };
    case 'gallery':
      return { src: PLACEHOLDER(800, 600), alt: '', caption: '' };
    default:
      return emptyItem(type);
  }
}

export interface BasicBlock {
  id: string;
  label: string;
  description: string;
  content: string;
}

const wrap = (inner: string) => `<section class="section bg-white"><div class="container-pf">${inner}</div></section>`;

/** Plain HTML (saved as a custom HTML section). Only classes the site's stylesheet already has. */
export const BASIC_BLOCKS: BasicBlock[] = [
  {
    id: 'basic-heading-text',
    label: 'Heading & text',
    description: 'A heading with a paragraph',
    content: wrap('<div class="mx-auto max-w-3xl"><h2 class="heading-lg text-ink-900">A heading</h2><p class="lead mt-4">A paragraph of text. Double-click to edit it.</p></div>'),
  },
  {
    id: 'basic-text',
    label: 'Paragraph',
    description: 'A block of text',
    content: '<p class="lead">A paragraph of text. Double-click to edit it.</p>',
  },
  {
    id: 'basic-image',
    label: 'Image',
    description: 'A single image',
    content: `<img src="${PLACEHOLDER(1200, 700)}" alt="" class="h-auto w-full rounded-2xl" />`,
  },
  {
    id: 'basic-button',
    label: 'Button',
    description: 'A link styled as a button',
    content: '<a href="/contact-us/" class="btn-primary">Button text</a>',
  },
  {
    id: 'basic-columns',
    label: 'Two columns',
    description: 'Text in two columns',
    content: wrap(
      '<div class="grid items-center gap-10 lg:grid-cols-2 lg:gap-16"><div><h3 class="text-xl font-bold text-ink-900">Left column</h3><p class="mt-3 leading-relaxed text-ink-600">Text for the left column.</p></div><div><h3 class="text-xl font-bold text-ink-900">Right column</h3><p class="mt-3 leading-relaxed text-ink-600">Text for the right column.</p></div></div>',
    ),
  },
  {
    id: 'basic-section',
    label: 'Empty section',
    description: 'A full-width band to drop content into',
    content: wrap('<div class="mx-auto max-w-3xl text-center"><p class="lead">Drop blocks here.</p></div>'),
  },
  {
    id: 'basic-divider',
    label: 'Divider',
    description: 'A horizontal line',
    content: '<hr class="my-8 border-ink-100" />',
  },
];
