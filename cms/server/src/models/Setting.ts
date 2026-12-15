import mongoose, { Schema } from 'mongoose';

// Single document (key: 'main'). The SMTP password is stored AES-256-GCM encrypted.
const schema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    general: {
      siteName: { type: String, default: 'PrintFast' },
      adminEmail: { type: String, default: '' },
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
    /** lib/seoSchema.ts seoSettingsSchema; validated on save. */
    seo: { type: Schema.Types.Mixed, default: null },
    /** lib/seoSchema.ts trackingSchema; validated on save. */
    tracking: { type: Schema.Types.Mixed, default: null },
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
    notifyOnSubmission: s.general?.notifyOnSubmission ?? true,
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
