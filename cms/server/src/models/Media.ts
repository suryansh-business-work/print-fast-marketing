import { kindOfMime } from '../lib/uploads.js';
import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

const schema = new Schema(
  {
    filename: { type: String, required: true, unique: true },
    originalName: { type: String, default: '' },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    kind: { type: String, enum: ['image', 'audio', 'video', 'document'], default: 'image', index: true },
    /** Virtual folder (MediaFolder). Moving never changes the file's URL. */
    folder: { type: Schema.Types.ObjectId, ref: 'MediaFolder', default: null, index: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    /** Where the bytes live: this server's uploads volume, or ImageKit (lib/storage.ts). */
    provider: { type: String, enum: ['vps', 'imagekit'], default: 'vps' },
    /** ImageKit fileId and CDN URL; empty for files on the VPS. */
    remoteId: { type: String, default: '' },
    remoteUrl: { type: String, default: '' },
  },
  { timestamps: true },
);

export type MediaDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Media = mongoose.model('Media', schema);

export const mediaUrl = (filename: string) => `/media/${filename}`;

export const serializeMedia = (m: MediaDoc) => ({
  id: String(m._id),
  url: m.provider === 'imagekit' && m.remoteUrl ? m.remoteUrl : mediaUrl(m.filename),
  provider: (m.provider as 'vps' | 'imagekit') || 'vps',
  filename: m.filename,
  originalName: m.originalName,
  mime: m.mime,
  size: m.size,
  kind: (m.kind as string) || kindOfMime(m.mime),
  folderId: m.folder ? String(m.folder) : null,
  createdAt: (m as unknown as { createdAt: Date }).createdAt.toISOString(),
});

// Folders only organise the library; files stay flat in the uploads volume.
const folderSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    parent: { type: Schema.Types.ObjectId, ref: 'MediaFolder', default: null, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  },
  { timestamps: true },
);
folderSchema.index({ parent: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export type MediaFolderDoc = HydratedDocument<InferSchemaType<typeof folderSchema>>;
export const MediaFolder = mongoose.model('MediaFolder', folderSchema);
