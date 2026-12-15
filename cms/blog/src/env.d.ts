/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_SITE_ID?: string;
  readonly PUBLIC_MAIN_SITE_URL?: string;
  readonly PUBLIC_SHOP_SITE_URL?: string;
  readonly PUBLIC_ROAS_APP_URL?: string;
  readonly PUBLIC_ROAS_API_URL?: string;
}

declare namespace App {
  interface Locals {
    /** Per-page SEO fields for the CMS's server-side SEO pass (see middleware.ts). */
    pfSeo?: Record<string, string | boolean> | null;
  }
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

