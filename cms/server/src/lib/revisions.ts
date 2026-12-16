import type { Request } from 'express';
import { Revision } from '../models/Revision.js';

/** How many versions are kept per page / post. */
export const MAX_REVISIONS = 20;

/** Sent by the admin with a save, to say which editor made it. */
export const EDITOR_HEADER = 'x-pf-editor';
const EDITORS = ['legacy', 'live', 'ai', 'import', 'restore', 'json-import', 'post-editor'];

type Json = Record<string, unknown>;
type Section = Json & { id?: string };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What changed between two snapshots, for the history list. */
export function diffSummary(before: Json | null, after: Json, entity: 'page' | 'post') {
  if (!before) return { summary: entity === 'page' ? `Created with ${((after.sections as unknown[]) ?? []).length} sections` : 'Created', changedSections: [] as string[] };
  const parts: string[] = [];
  const changedSections: string[] = [];
  if (entity === 'page') {
    const b = new Map(((before.sections as Section[]) ?? []).map((s) => [String(s.id), s]));
    const a = (after.sections as Section[]) ?? [];
    let added = 0;
    let edited = 0;
    for (const s of a) {
      const old = b.get(String(s.id));
      if (!old) {
        added++;
        changedSections.push(String(s.id));
      } else if (!same(old, s)) {
        edited++;
        changedSections.push(String(s.id));
      }
      b.delete(String(s.id));
    }
    const removed = b.size;
    const order = same(((before.sections as Section[]) ?? []).map((s) => s.id).filter((id) => a.some((x) => x.id === id)), a.map((s) => s.id).filter((id) => ((before.sections as Section[]) ?? []).some((x) => x.id === id)));
    if (added) parts.push(`${added} section${added > 1 ? 's' : ''} added`);
    if (edited) parts.push(`${edited} section${edited > 1 ? 's' : ''} changed`);
    if (removed) parts.push(`${removed} section${removed > 1 ? 's' : ''} removed`);
    if (!order) parts.push('sections reordered');
  } else if (!same(before.content, after.content)) {
    parts.push('content');
  }
  for (const k of ['title', 'slug', 'status', 'excerpt']) if (k in after && !same(before[k], after[k])) parts.push(k);
  const seoKeys = ['seoTitle', 'seoDescription', 'seoKeywords', 'canonical', 'ogTitle', 'ogDescription', 'ogImage', 'noindex', 'nofollow', 'schemaJson'];
  if (seoKeys.some((k) => !same(before[k], after[k]))) parts.push('SEO');
  return { summary: parts.length ? parts.join(' · ') : 'No content changes', changedSections };
}

const actionOf = (before: Json | null, after: Json, editor: string) => {
  if (editor === 'restore') return 'restored';
  if (editor === 'import' || editor === 'json-import') return 'imported';
  if (!before) return 'created';
  if (before.status !== 'published' && after.status === 'published') return 'published';
  if (before.status === 'published' && after.status === 'draft') return 'unpublished';
  return 'updated';
};

/**
 * Save a version of a page or post after a successful write. Never throws:
 * history is best-effort and must not fail the save itself.
 */
export async function recordRevision(opts: {
  entity: 'page' | 'post';
  id: unknown;
  before: Json | null;
  after: Json;
  req?: Request;
  editor?: string;
  action?: string;
}) {
  try {
    const { entity, id, before, after, req } = opts;
    const headerEditor = String(req?.get(EDITOR_HEADER) ?? '');
    const editor = opts.editor ?? (EDITORS.includes(headerEditor) ? headerEditor : '');
    const last = await Revision.findOne({ entity, entityId: id }).sort({ version: -1 }).select('version');
    const version = (last?.version ?? 0) + 1;
    const { summary, changedSections } = diffSummary(before, after, entity);
    await Revision.create({
      entity,
      entityId: id,
      version,
      action: opts.action ?? (editor === 'ai' && before ? 'ai' : actionOf(before, after, editor)),
      title: String(after.title ?? ''),
      status: String(after.status ?? 'draft'),
      snapshot: after,
      summary,
      changedSections,
      by: req?.admin ? { id: req.admin._id, name: req.admin.name || '', email: req.admin.email } : { id: null, name: 'System', email: '' },
      via: req?.via ?? 'system',
      client: req?.viaClient ?? '',
      editor,
    });
    // Keep only the newest MAX_REVISIONS.
    const stale = await Revision.find({ entity, entityId: id }).sort({ version: -1 }).skip(MAX_REVISIONS).select('_id');
    if (stale.length) await Revision.deleteMany({ _id: { $in: stale.map((r) => r._id) } });
  } catch (err) {
    console.warn('[cms] could not record a revision:', err instanceof Error ? err.message : err);
  }
}

export const deleteRevisions = (entity: 'page' | 'post', id: unknown) => Revision.deleteMany({ entity, entityId: id });

/** The fields of a page snapshot that restore / import put back. */
export const PAGE_SNAPSHOT_KEYS = [
  'title', 'site', 'slug', 'status', 'seoTitle', 'seoDescription', 'ogImage', 'noindex', 'seoKeywords', 'canonical',
  'ogTitle', 'ogDescription', 'nofollow', 'schemaJson', 'sections',
] as const;

export const POST_SNAPSHOT_KEYS = [
  'title', 'slug', 'excerpt', 'content', 'coverImage', 'coverImageAlt', 'categories', 'tags', 'authorName', 'authors',
  'status', 'publishedAt', 'featured', 'seoTitle', 'seoDescription', 'ogImage', 'noindex', 'seoKeywords', 'canonical',
  'ogTitle', 'ogDescription', 'nofollow', 'schemaJson',
] as const;

export const pick = (obj: Json, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));
