import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { Media, serializeMedia } from '../models/Media.js';
import { ah, escapeRegex, HttpError, pageParams, str } from '../lib/http.js';
import { imageUpload, storeImage } from '../lib/uploads.js';
import { config } from '../config.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export const mediaRouter = Router();
mediaRouter.use(requireAuth, requirePermission('blogs', 'settings'));

mediaRouter.post('/', imageUpload.single('file'), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an image to upload', { file: 'Choose an image' });
  const stored = storeImage(req.file.buffer, req.file.originalname);
  const media = await Media.create({ ...stored, originalName: req.file.originalname.slice(0, 200), uploadedBy: req.admin!._id });
  res.status(201).json({ file: serializeMedia(media) });
}));

mediaRouter.get('/', ah(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 200);
  const search = str(req.query.search);
  const filter = search ? { originalName: new RegExp(escapeRegex(search), 'i') } : {};
  const [items, total] = await Promise.all([
    Media.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Media.countDocuments(filter),
  ]);
  res.json({ items: items.map(serializeMedia), total, page, limit });
}));

mediaRouter.delete('/:id', ah(async (req, res) => {
  const media = await Media.findById(req.params.id).catch(() => null);
  if (!media) throw new HttpError(404, 'File not found');
  fs.rmSync(path.join(config.uploadsDir, path.basename(media.filename)), { force: true });
  await media.deleteOne();
  res.status(204).end();
}));
