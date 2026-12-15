import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

const schema = new Schema(
  {
    form: { type: String, required: true, index: true },
    fields: { type: Schema.Types.Mixed, default: {} },
    pageUrl: { type: String, default: '' },
    referrer: { type: String, default: '' },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    status: { type: String, enum: ['new', 'read', 'archived'], default: 'new', index: true },
    // Flattened "key: value" text so admin search is one indexed-ish regex.
    searchText: { type: String, default: '' },
  },
  { timestamps: true },
);
schema.index({ createdAt: -1 });

export type SubmissionDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Submission = mongoose.model('Submission', schema);

export const serializeSubmission = (s: SubmissionDoc) => ({
  id: String(s._id),
  form: s.form,
  fields: (s.fields ?? {}) as Record<string, string>,
  pageUrl: s.pageUrl,
  referrer: s.referrer,
  ip: s.ip,
  userAgent: s.userAgent,
  status: s.status,
  createdAt: (s as unknown as { createdAt: Date }).createdAt.toISOString(),
});
