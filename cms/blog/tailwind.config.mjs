import preset from '../../packages/common/tailwind.preset.mjs';
import { commonContentGlob } from '../../packages/common/src/aliases.mjs';

/** @type {import('tailwindcss').Config} */
export default {
  presets: [preset],
  content: [
    './src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue}',
    // The shared design system ships the majority of the markup.
    commonContentGlob,
  ],
  theme: {
    extend: {
      // `prose-pf`: Tailwind Typography in PrintFast colours (navy ink + brand red),
      // with a matching `dark:prose-invert` palette. Used for CMS post bodies.
      typography: ({ theme }) => ({
        pf: {
          css: {
            '--tw-prose-body': theme('colors.ink.700'),
            '--tw-prose-headings': theme('colors.ink.900'),
            '--tw-prose-lead': theme('colors.ink.600'),
            '--tw-prose-links': theme('colors.brand.600'),
            '--tw-prose-bold': theme('colors.ink.900'),
            '--tw-prose-counters': theme('colors.brand.600'),
            '--tw-prose-bullets': theme('colors.brand.500'),
            '--tw-prose-hr': theme('colors.ink.200'),
            '--tw-prose-quotes': theme('colors.ink.900'),
            '--tw-prose-quote-borders': theme('colors.brand.500'),
            '--tw-prose-captions': theme('colors.ink.500'),
            '--tw-prose-kbd': theme('colors.ink.900'),
            '--tw-prose-code': theme('colors.brand.700'),
            '--tw-prose-pre-code': theme('colors.ink.100'),
            '--tw-prose-pre-bg': theme('colors.ink.950'),
            '--tw-prose-th-borders': theme('colors.ink.300'),
            '--tw-prose-td-borders': theme('colors.ink.200'),
            '--tw-prose-invert-body': theme('colors.ink.200'),
            '--tw-prose-invert-headings': '#ffffff',
            '--tw-prose-invert-lead': theme('colors.ink.300'),
            '--tw-prose-invert-links': theme('colors.brand.400'),
            '--tw-prose-invert-bold': '#ffffff',
            '--tw-prose-invert-counters': theme('colors.brand.400'),
            '--tw-prose-invert-bullets': theme('colors.brand.400'),
            '--tw-prose-invert-hr': theme('colors.ink.800'),
            '--tw-prose-invert-quotes': theme('colors.ink.100'),
            '--tw-prose-invert-quote-borders': theme('colors.brand.500'),
            '--tw-prose-invert-captions': theme('colors.ink.400'),
            '--tw-prose-invert-kbd': '#ffffff',
            '--tw-prose-invert-code': theme('colors.brand.300'),
            '--tw-prose-invert-pre-code': theme('colors.ink.100'),
            '--tw-prose-invert-pre-bg': 'rgba(0,0,0,0.4)',
            '--tw-prose-invert-th-borders': theme('colors.ink.600'),
            '--tw-prose-invert-td-borders': theme('colors.ink.800'),
          },
        },
      }),
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
    require('@tailwindcss/typography'),
  ],
};
