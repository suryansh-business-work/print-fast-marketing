import { Router } from 'express';
import * as yup from 'yup';
import { ah, validate } from '../lib/http.js';
import { requireFeature } from '../lib/features.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { imagekitTest, loadStorage, publicStorage, saveStorage, storageSchema } from '../lib/storage.js';
import { Media } from '../models/Media.js';

/** Settings → Media storage. Mounted at /api/cms/settings/storage. */
export const storageRouter = Router();
storageRouter.use(requireAuth, requirePermission('settings'), requireFeature('media.storage'));

storageRouter.get('/', ah(async (_req, res) => {
  const [s, onImagekit, onVps] = await Promise.all([loadStorage(), Media.countDocuments({ provider: 'imagekit' }), Media.countDocuments({ provider: { $ne: 'imagekit' } })]);
  res.json({ storage: publicStorage(s), counts: { vps: onVps, imagekit: onImagekit } });
}));

storageRouter.put('/', ah(async (req, res) => {
  const input = await validate(storageSchema, req.body);
  res.json({ storage: publicStorage(await saveStorage(input)) });
}));

/** Check a typed key (or the saved one) against ImageKit without saving. */
storageRouter.post('/imagekit/test', requireFeature('media.storage.imagekit'), ah(async (req, res) => {
  const input = await validate(yup.object({ privateKey: yup.string().trim().max(200).default('') }), req.body ?? {});
  await imagekitTest(input.privateKey);
  res.json({ ok: true });
}));
