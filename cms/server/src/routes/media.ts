import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import mongoose from 'mongoose';
import * as yup from 'yup';
import { Media, MediaFolder, serializeMedia, type MediaDoc, type MediaFolderDoc } from '../models/Media.js';
import { Post } from '../models/Post.js';
import { Page } from '../models/Page.js';
import { ah, escapeRegex, HttpError, pageParams, str, validate } from '../lib/http.js';
import { diskStats, mediaFilename, mediaUpload, storeUpload } from '../lib/uploads.js';
import { config } from '../config.js';
import { imagekitDelete, imagekitFetch, imagekitUpload, pickProvider } from '../lib/storage.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

// Media library as a file manager. Folders are virtual (MediaFolder); the files
// stay flat in the uploads volume so moving one never breaks a URL in use.
export const mediaRouter = Router();
mediaRouter.use(requireAuth, requirePermission('blogs', 'pages', 'settings'));

const oid = (v: unknown) => (typeof v === 'string' && mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(v) : null);
const filePath = (m: Pick<MediaDoc, 'filename'>) => path.join(config.uploadsDir, path.basename(m.filename));

/** 'root' / '' / null -> root; otherwise the folder must exist. */
async function folderOrRoot(id: unknown): Promise<MediaFolderDoc | null> {
  if (id === undefined || id === null || id === '' || id === 'root') return null;
  const folder = oid(id) ? await MediaFolder.findById(oid(id)) : null;
  if (!folder) throw new HttpError(404, 'That folder no longer exists');
  return folder;
}

async function breadcrumbs(folder: MediaFolderDoc | null) {
  const trail: Array<{ id: string; name: string }> = [];
  for (let f = folder, guard = 0; f && guard < 50; guard++) {
    trail.unshift({ id: String(f._id), name: f.name });
    f = f.parent ? await MediaFolder.findById(f.parent) : null;
  }
  return trail;
}

/** Every folder id inside `rootId`, the folder itself included. */
async function subtreeIds(rootId: mongoose.Types.ObjectId): Promise<mongoose.Types.ObjectId[]> {
  const ids = [rootId];
  for (let i = 0; i < ids.length && ids.length < 5000; i++) {
    const kids = await MediaFolder.find({ parent: ids[i] }).select('_id').lean();
    ids.push(...kids.map((k) => k._id));
  }
  return ids;
}

const serializeFolder = (f: MediaFolderDoc, counts?: { folders: number; files: number }) => ({
  id: String(f._id),
  name: f.name,
  parentId: f.parent ? String(f.parent) : null,
  folderCount: counts?.folders ?? 0,
  fileCount: counts?.files ?? 0,
  createdAt: (f as unknown as { createdAt: Date }).createdAt.toISOString(),
});

const nameRule = yup
  .string()
  .trim()
  .required('Name is required')
  .max(80, 'Keep the name under 80 characters')
  .test('chars', 'Names cannot contain / \\ : * ? " < > |', (v) => !v || !/[/\\:*?"<>|]/.test(v));

async function uniqueFolderName(name: string, parent: mongoose.Types.ObjectId | null, exceptId?: mongoose.Types.ObjectId) {
  const clash = await MediaFolder.findOne({ parent, name: new RegExp(`^${escapeRegex(name)}$`, 'i'), ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  return !clash;
}

/** Next free "Name (copy)", "Name (copy 2)" … among the target's folders. */
async function freeFolderName(name: string, parent: mongoose.Types.ObjectId | null) {
  if (await uniqueFolderName(name, parent)) return name;
  for (let i = 1; i < 500; i++) {
    const candidate = i === 1 ? `${name} (copy)` : `${name} (copy ${i})`;
    if (await uniqueFolderName(candidate, parent)) return candidate;
  }
  return `${name} (${Date.now()})`;
}

// ---------------------------------------------------------------------------
// Browse
// ---------------------------------------------------------------------------
const KINDS = ['image', 'audio', 'video', 'document'];
const SORTS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  name: { originalName: 1 },
  size: { size: -1 },
};

mediaRouter.get('/', ah(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 200);
  const search = str(req.query.search);
  const kind = str(req.query.kind);
  // Searching looks through every folder; browsing shows one folder.
  const everywhere = !!search || req.query.all === '1';
  const folder = everywhere ? null : await folderOrRoot(str(req.query.folder) || null);
  const filter: Record<string, unknown> = {};
  if (!everywhere) filter.folder = folder ? folder._id : null;
  if (search) filter.originalName = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
  if (KINDS.includes(kind)) filter.$or = kind === 'image' ? [{ kind: 'image' }, { kind: { $exists: false } }] : [{ kind }];
  const sort = SORTS[str(req.query.sort)] ?? SORTS.newest;

  const folderFilter: Record<string, unknown> = everywhere
    ? search ? { name: new RegExp(escapeRegex(search.slice(0, 100)), 'i') } : { _id: null }
    : { parent: folder ? folder._id : null };
  const [items, total, folders] = await Promise.all([
    Media.find(filter).collation({ locale: 'en' }).sort(sort).skip(skip).limit(limit),
    Media.countDocuments(filter),
    page === 1 && !KINDS.includes(kind) ? MediaFolder.find(folderFilter).collation({ locale: 'en' }).sort({ name: 1 }) : [],
  ]);
  const ids = folders.map((f) => f._id);
  const [subFolders, files] = await Promise.all([
    MediaFolder.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([{ $match: { parent: { $in: ids } } }, { $group: { _id: '$parent', n: { $sum: 1 } } }]),
    Media.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([{ $match: { folder: { $in: ids } } }, { $group: { _id: '$folder', n: { $sum: 1 } } }]),
  ]);
  const count = (rows: Array<{ _id: mongoose.Types.ObjectId; n: number }>, id: unknown) => rows.find((r) => String(r._id) === String(id))?.n ?? 0;

  res.json({
    folder: folder ? serializeFolder(folder) : null,
    breadcrumbs: await breadcrumbs(folder),
    folders: folders.map((f) => serializeFolder(f, { folders: count(subFolders, f._id), files: count(files, f._id) })),
    items: items.map(serializeMedia),
    total,
    page,
    limit,
  });
}));

/** Every folder, for the "Move to…" / "Copy to…" picker. */
mediaRouter.get('/folders', ah(async (_req, res) => {
  const all = await MediaFolder.find().collation({ locale: 'en' }).sort({ name: 1 });
  res.json({ items: all.map((f) => serializeFolder(f)) });
}));

mediaRouter.get('/storage', ah(async (_req, res) => {
  const [disk, byKind] = await Promise.all([
    diskStats(config.uploadsDir),
    Media.aggregate<{ _id: string | null; bytes: number; count: number }>([
      { $group: { _id: { $ifNull: ['$kind', 'image'] }, bytes: { $sum: '$size' }, count: { $sum: 1 } } },
    ]),
  ]);
  const kinds = Object.fromEntries(KINDS.map((k) => [k, { bytes: 0, count: 0 }])) as Record<string, { bytes: number; count: number }>;
  for (const r of byKind) kinds[r._id ?? 'image'] = { bytes: r.bytes, count: r.count };
  const library = Object.values(kinds).reduce((a, k) => ({ bytes: a.bytes + k.bytes, count: a.count + k.count }), { bytes: 0, count: 0 });
  res.json({ disk, library, byKind: kinds, folders: await MediaFolder.countDocuments() });
}));

// ---------------------------------------------------------------------------
// Upload (one or many). ?accept=image limits to images (cover / editor fields).
// ---------------------------------------------------------------------------
mediaRouter.post('/', mediaUpload.any(), ah(async (req, res) => {
  const uploads = (req.files as Express.Multer.File[] | undefined) ?? [];
  try {
    if (!uploads.length) throw new HttpError(400, 'Choose a file to upload', { file: 'Choose a file' });
    const folder = await folderOrRoot(str(req.query.folder) || str((req.body as Record<string, unknown>)?.folder) || null);
    const imageOnly = req.query.accept === 'image';
    const provider = await pickProvider(req.query.storage ?? (req.body as Record<string, unknown>)?.storage, req.via);
    const created: MediaDoc[] = [];
    const failed: Array<{ name: string; error: string }> = [];
    for (const up of uploads) {
      try {
        const stored = storeUpload(up.path, up.originalname, { imageOnly });
        let remote: { provider: 'imagekit'; remoteId: string; remoteUrl: string } | null = null;
        if (provider === 'imagekit') {
          const local = path.join(config.uploadsDir, stored.filename);
          try {
            const r = await imagekitUpload(local, stored.filename, stored.mime);
            remote = { provider: 'imagekit', remoteId: r.fileId, remoteUrl: r.url };
          } catch (err) {
            fs.rmSync(local, { force: true });
            throw err;
          }
          // The CDN has it; the server copy is no longer needed.
          fs.rmSync(local, { force: true });
        }
        created.push(
          await Media.create({
            ...stored,
            ...(remote ?? {}),
            originalName: up.originalname.slice(0, 200),
            folder: folder?._id ?? null,
            uploadedBy: req.admin!._id,
          }),
        );
      } catch (err) {
        failed.push({ name: up.originalname, error: err instanceof HttpError ? err.message : 'Upload failed' });
      }
    }
    if (!created.length) {
      const first = failed[0];
      throw new HttpError(uploads.length === 1 && first ? 415 : 400, first?.error ?? 'Upload failed', { file: first?.error ?? 'Upload failed' });
    }
    // `file` keeps the single-upload shape the post editor already uses.
    res.status(201).json({ file: serializeMedia(created[0]), files: created.map(serializeMedia), failed });
  } finally {
    for (const up of uploads) fs.rmSync(up.path, { force: true });
  }
}));

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------
mediaRouter.post('/folders', ah(async (req, res) => {
  const input = await validate(yup.object({ name: nameRule, parentId: yup.string().nullable().default(null) }), req.body);
  const parent = await folderOrRoot(input.parentId);
  if (!(await uniqueFolderName(input.name, parent?._id ?? null))) {
    throw new HttpError(409, 'A folder with that name is already here', { name: 'A folder with that name is already here' });
  }
  const folder = await MediaFolder.create({ name: input.name, parent: parent?._id ?? null, createdBy: req.admin!._id });
  res.status(201).json({ folder: serializeFolder(folder) });
}));

mediaRouter.patch('/folders/:id', ah(async (req, res) => {
  const folder = await folderOrRoot(String(req.params.id));
  if (!folder) throw new HttpError(404, 'That folder no longer exists');
  const input = await validate(yup.object({ name: nameRule.optional(), parentId: yup.string().nullable() }), req.body);
  let parent = folder.parent as mongoose.Types.ObjectId | null;
  if (input.parentId !== undefined) {
    const target = await folderOrRoot(input.parentId);
    if (target && (await subtreeIds(folder._id)).some((id) => id.equals(target._id))) {
      throw new HttpError(400, 'A folder cannot be moved into itself');
    }
    parent = target?._id ?? null;
  }
  const name = input.name ?? folder.name;
  if (!(await uniqueFolderName(name, parent, folder._id))) {
    throw new HttpError(409, 'A folder with that name is already there', { name: 'A folder with that name is already there' });
  }
  folder.set({ name, parent });
  await folder.save();
  res.json({ folder: serializeFolder(folder) });
}));

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------
mediaRouter.patch('/:id', ah(async (req, res) => {
  const media = oid(req.params.id) ? await Media.findById(oid(req.params.id)) : null;
  if (!media) throw new HttpError(404, 'File not found');
  const input = await validate(yup.object({ name: nameRule.optional(), folderId: yup.string().nullable() }), req.body);
  if (input.name !== undefined) media.originalName = input.name;
  if (input.folderId !== undefined) media.folder = (await folderOrRoot(input.folderId))?._id ?? null;
  await media.save();
  res.json({ file: serializeMedia(media) });
}));

/** Posts and pages whose content points at any of these files. */
async function usage(files: Array<Pick<MediaDoc, 'filename'>>) {
  if (!files.length) return [];
  const rx = new RegExp(files.map((f) => escapeRegex(path.basename(f.filename))).join('|'));
  const [posts, pages] = await Promise.all([
    Post.find({ $or: [{ content: rx }, { coverImage: rx }] }).select('title').limit(20).lean(),
    // Sections are free-form; pages are few, so match their JSON here.
    Page.find()
      .select('title sections ogImage')
      .lean()
      .then((all) => all.filter((p) => rx.test(JSON.stringify(p.sections ?? [])) || rx.test(p.ogImage ?? '')).slice(0, 20)),
  ]);
  return [...posts.map((p) => ({ type: 'post' as const, id: String(p._id), title: p.title })), ...pages.map((p) => ({ type: 'page' as const, id: String(p._id), title: p.title }))];
}

/** Remove a file's bytes from wherever they live. */
async function removeBytes(m: MediaDoc) {
  if (m.provider === 'imagekit') {
    if (m.remoteId) await imagekitDelete(m.remoteId);
    return;
  }
  fs.rmSync(filePath(m), { force: true });
}

async function copyFile(src: MediaDoc, folder: mongoose.Types.ObjectId | null, adminId: unknown) {
  const filename = mediaFilename(src.originalName || src.filename, src.mime);
  const local = path.join(config.uploadsDir, filename);
  let remote: { provider: 'imagekit'; remoteId: string; remoteUrl: string } | null = null;
  if (src.provider === 'imagekit') {
    // Copy of a CDN file = download it and upload it again under the new name.
    fs.writeFileSync(local, await imagekitFetch(src.remoteUrl));
    try {
      const r = await imagekitUpload(local, filename, src.mime);
      remote = { provider: 'imagekit', remoteId: r.fileId, remoteUrl: r.url };
    } finally {
      fs.rmSync(local, { force: true });
    }
  } else {
    fs.copyFileSync(filePath(src), local);
  }
  return Media.create({
    ...(remote ?? {}),
    filename,
    originalName: src.originalName,
    mime: src.mime,
    size: src.size,
    kind: src.kind,
    folder,
    uploadedBy: adminId,
  });
}

async function copyFolder(src: MediaFolderDoc, parent: mongoose.Types.ObjectId | null, adminId: unknown, counter: { files: number; folders: number }) {
  const copy = await MediaFolder.create({ name: await freeFolderName(src.name, parent), parent, createdBy: adminId });
  counter.folders++;
  for (const f of await Media.find({ folder: src._id })) {
    await copyFile(f, copy._id, adminId);
    counter.files++;
  }
  for (const child of await MediaFolder.find({ parent: src._id })) await copyFolder(child, copy._id, adminId, counter);
  return copy;
}

const bulkSchema = yup.object({
  action: yup.string().oneOf(['move', 'copy', 'delete'] as const).required(),
  fileIds: yup.array(yup.string().required()).max(500).default([]),
  folderIds: yup.array(yup.string().required()).max(100).default([]),
  targetFolderId: yup.string().nullable().default(null),
  /** Delete even when posts or pages still use the files. */
  force: yup.boolean().default(false),
});

mediaRouter.post('/bulk', ah(async (req, res) => {
  const input = await validate(bulkSchema, req.body);
  const files = await Media.find({ _id: { $in: input.fileIds.map(oid).filter(Boolean) } });
  const folders = await MediaFolder.find({ _id: { $in: input.folderIds.map(oid).filter(Boolean) } });
  if (!files.length && !folders.length) throw new HttpError(400, 'Select at least one file or folder');

  if (input.action === 'delete') {
    const treeIds = (await Promise.all(folders.map((f) => subtreeIds(f._id)))).flat();
    const inside = treeIds.length ? await Media.find({ folder: { $in: treeIds } }) : [];
    const all = [...new Map([...files, ...inside].map((m) => [String(m._id), m])).values()];
    const usedBy = await usage(all);
    if (usedBy.length && !input.force) {
      return res.status(409).json({ error: 'Some files are still used on the website', usedBy, fileCount: all.length });
    }
    for (const m of all) await removeBytes(m);
    await Media.deleteMany({ _id: { $in: all.map((m) => m._id) } });
    await MediaFolder.deleteMany({ _id: { $in: treeIds } });
    return res.json({ ok: true, deletedFiles: all.length, deletedFolders: treeIds.length });
  }

  const target = await folderOrRoot(input.targetFolderId);
  const targetId = target?._id ?? null;

  if (input.action === 'move') {
    for (const f of folders) {
      if (target && (await subtreeIds(f._id)).some((id) => id.equals(target._id))) {
        throw new HttpError(400, `“${f.name}” cannot be moved into itself`);
      }
    }
    for (const f of folders) {
      if (String(f.parent ?? '') === String(targetId ?? '')) continue;
      f.set({ name: await freeFolderName(f.name, targetId), parent: targetId });
      await f.save();
    }
    await Media.updateMany({ _id: { $in: files.map((m) => m._id) } }, { $set: { folder: targetId } });
    return res.json({ ok: true, movedFiles: files.length, movedFolders: folders.length });
  }

  // copy
  for (const f of folders) {
    if (target && (await subtreeIds(f._id)).some((id) => id.equals(target._id))) {
      throw new HttpError(400, `“${f.name}” cannot be copied into itself`);
    }
  }
  const counter = { files: 0, folders: 0 };
  for (const m of files) {
    await copyFile(m, targetId, req.admin!._id);
    counter.files++;
  }
  for (const f of folders) await copyFolder(f, targetId, req.admin!._id, counter);
  res.json({ ok: true, copiedFiles: counter.files, copiedFolders: counter.folders });
}));

/** Single delete (kept for the post editor). ?force=1 deletes even if still used. */
mediaRouter.delete('/:id', ah(async (req, res) => {
  const media = oid(req.params.id) ? await Media.findById(oid(req.params.id)) : null;
  if (!media) throw new HttpError(404, 'File not found');
  const usedBy = await usage([media]);
  if (usedBy.length && req.query.force !== '1') {
    return res.status(409).json({ error: 'This file is still used on the website', usedBy });
  }
  await removeBytes(media);
  await media.deleteOne();
  res.status(204).end();
}));
