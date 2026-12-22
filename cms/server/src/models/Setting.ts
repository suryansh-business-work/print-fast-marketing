import mongoose, { Schema } from 'mongoose';

// Single document (key: 'main'). The SMTP password is stored AES-256-GCM encrypted.
const schema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    general: {
      siteName: { type: String, default: 'PrintFast' },
      adminEmail: { type: String, default: '' },
      /** Legacy: replaced by `forms` (Settings → Form submissions); only read until `forms` is first saved. */
      notifyOnSubmission: { type: Boolean, default: true },
    },
    smtp: {
      host: { type: String, default: '' },
      port: { type: Number, default: 587 },
      secure: { type: Boolean, default: false },
      user: { type: String, default: '' },
      passEnc: { type: String, default: '' },
      fromName: { type: String, default: 'PrintFast' },
      fromEmail: { type: String, default: '' },
    },
    /** Form-submission e-mail: lib/formSettings.ts formSettingsSchema; validated on save. null = derived from `general`. */
    forms: { type: Schema.Types.Mixed, default: null },
    /** lib/seoSchema.ts seoSettingsSchema; validated on save. */
    seo: { type: Schema.Types.Mixed, default: null },
    /** lib/seoSchema.ts trackingSchema; validated on save. */
    tracking: { type: Schema.Types.Mixed, default: null },
    /** lib/features.ts: { 'pages.liveEditor': false, ... }; missing keys are on. */
    features: { type: Schema.Types.Mixed, default: null },
    /** Settings → Advanced. passwordHash empty = the default password (lib/features.ts). */
    advanced: {
      passwordHash: { type: String, default: '' },
      changedAt: { type: Date, default: null },
    },
    /** OpenAI connection (lib/ai.ts). The key is AES-256-GCM encrypted. */
    openai: { type: Schema.Types.Mixed, default: null },
    /** Header / footer menus (lib/navigation.ts). */
    navigation: { type: Schema.Types.Mixed, default: null },
    /** Domains & DNS (lib/domains.ts). */
    domains: { type: Schema.Types.Mixed, default: null },
    // Not declared on purpose: `ssl` (renew window, check schedule, renew queue) and `domainSync`
    // (the host agent's last report) are written with atomic operators on the raw collection by
    // lib/domainSync.ts. Declaring them would let Mongoose write their defaults back on every
    // save of this document and overwrite a report or a queued renewal.
    /** robots.txt / sitemap.xml files and paths (lib/siteFiles.ts). */
    siteFiles: { type: Schema.Types.Mixed, default: null },
    /** Redirects (lib/redirects.ts). */
    redirects: { type: Schema.Types.Mixed, default: null },
    /** Site-wide CMS preferences: locale, blog, maintenance, security (lib/preferences.ts). */
    preferences: { type: Schema.Types.Mixed, default: null },
    /** Where uploaded media is kept: VPS or ImageKit (lib/storage.ts). The ImageKit key is encrypted. */
    storage: { type: Schema.Types.Mixed, default: null },
    /** Dashboard report by email and Slack (lib/digest.ts). Tokens are encrypted. */
    digest: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

export const Setting = mongoose.model('Setting', schema);

export async function getSettingsDoc() {
  return (await Setting.findOne({ key: 'main' })) ?? (await Setting.create({ key: 'main' }));
}

export const serializeSettings = (s: Awaited<ReturnType<typeof getSettingsDoc>>) => ({
  general: {
    siteName: s.general?.siteName ?? 'PrintFast',
    adminEmail: s.general?.adminEmail ?? '',
  },
  smtp: {
    host: s.smtp?.host ?? '',
    port: s.smtp?.port ?? 587,
    secure: s.smtp?.secure ?? false,
    user: s.smtp?.user ?? '',
    hasPassword: Boolean(s.smtp?.passEnc),
    fromName: s.smtp?.fromName ?? '',
    fromEmail: s.smtp?.fromEmail ?? '',
  },
});
