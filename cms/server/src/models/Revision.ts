import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

// One saved version of a page or blog post (lib/revisions.ts). The newest
// MAX_REVISIONS per document are kept; older ones are pruned on every save.
const schema = new Schema(
  {
    entity: { type: String, enum: ['page', 'post'], required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    /** 1, 2, 3 … per document, never reused. */
    version: { type: Number, required: true },
    /** created | updated | published | unpublished | restored | imported | ai */
    action: { type: String, default: 'updated' },
    title: { type: String, default: '' },
    status: { type: String, default: 'draft' },
    /** The full document as saved (what restore puts back). */
    snapshot: { type: Schema.Types.Mixed, required: true },
    /** Short human summary of what changed, e.g. "2 sections changed · title". */
    summary: { type: String, default: '' },
    /** Section ids whose content changed in this version (pages only). */
    changedSections: { type: [String], default: [] },
    by: {
      id: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
      name: { type: String, default: '' },
      email: { type: String, default: '' },
    },
    /** admin = signed-in user; mcp = AI app over MCP; api = personal API token. */
    via: { type: String, enum: ['admin', 'mcp', 'api', 'system'], default: 'admin' },
    /** The MCP app or token name. */
    client: { type: String, default: '' },
    /** legacy | live | ai | import | restore | json-import | '' */
    editor: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false },
);

schema.index({ entity: 1, entityId: 1, version: -1 }, { unique: true });

export type RevisionDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const Revision = mongoose.model('Revision', schema);

export const serializeRevision = (r: RevisionDoc, withSnapshot = false) => ({
  id: String(r._id),
  entity: r.entity as 'page' | 'post',
  entityId: String(r.entityId),
  version: r.version,
  action: r.action,
  title: r.title,
  status: r.status,
  summary: r.summary,
  changedSections: r.changedSections ?? [],
  by: { id: r.by?.id ? String(r.by.id) : null, name: r.by?.name ?? '', email: r.by?.email ?? '' },
  via: r.via as 'admin' | 'mcp' | 'api' | 'system',
  client: r.client ?? '',
  editor: r.editor ?? '',
  createdAt: (r as unknown as { createdAt: Date }).createdAt.toISOString(),
  ...(withSnapshot ? { snapshot: r.snapshot as Record<string, unknown> } : {}),
});
