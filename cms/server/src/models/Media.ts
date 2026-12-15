import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

const schema = new Schema(
  {
    filename: { type: String, required: true, unique: true },
    originalName: { type: String, default: '' },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true },
);

export type MediaDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Media = mongoose.model('Media', schema);

export const mediaUrl = (filename: string) => `/media/${filename}`;

export const serializeMedia = (m: MediaDoc) => ({
  id: String(m._id),
  url: mediaUrl(m.filename),
  filename: m.filename,
  originalName: m.originalName,
  mime: m.mime,
  size: m.size,
  createdAt: (m as unknown as { createdAt: Date }).createdAt.toISOString(),
});
