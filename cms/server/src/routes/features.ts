import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as yup from 'yup';
import { getSettingsDoc } from '../models/Setting.js';
import { ah, HttpError, passwordRule, validate } from '../lib/http.js';
import {
  checkAdvancedPassword,
  cleanFeatureInput,
  FEATURES,
  featuresNow,
  hashAdvancedPassword,
  issueUnlockToken,
  requireUnlocked,
  setFeaturesCache,
  UNLOCK_MINUTES,
} from '../lib/features.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

/**
 * Feature switches. GET is open to every signed-in admin (the portal hides what
 * is off); changing them needs the settings permission and the Advanced password.
 */
export const featuresRouter = Router();
featuresRouter.use(requireAuth);

export async function loadFeatures() {
  const s = await getSettingsDoc();
  setFeaturesCache(s.features);
}

featuresRouter.get('/', ah(async (_req, res) => {
  res.json({ features: featuresNow() });
}));

const unlockLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in a few minutes.' } });

featuresRouter.post('/unlock', requirePermission('settings'), unlockLimiter, ah(async (req, res) => {
  const { password } = await validate(yup.object({ password: yup.string().required('Enter the advanced password') }), req.body);
  const s = await getSettingsDoc();
  if (!(await checkAdvancedPassword(password, s.advanced?.passwordHash))) throw new HttpError(401, 'Wrong advanced password', { password: 'Wrong password' });
  res.json({ ...issueUnlockToken(String(req.admin!._id)), minutes: UNLOCK_MINUTES });
}));

/** The switch tree with stored values (needs the unlock token). */
featuresRouter.get('/advanced', requirePermission('settings'), requireUnlocked, ah(async (_req, res) => {
  const s = await getSettingsDoc();
  res.json({
    tree: FEATURES,
    stored: (s.features ?? {}) as Record<string, boolean>,
    features: featuresNow(),
    passwordChangedAt: s.advanced?.changedAt ?? null,
    usingDefaultPassword: !s.advanced?.passwordHash,
  });
}));

featuresRouter.put('/', requirePermission('settings'), requireUnlocked, ah(async (req, res) => {
  const stored = cleanFeatureInput(req.body?.features);
  const s = await getSettingsDoc();
  s.set('features', stored);
  s.markModified('features');
  await s.save();
  setFeaturesCache(stored);
  res.json({ stored, features: featuresNow() });
}));

featuresRouter.put('/password', requirePermission('settings'), requireUnlocked, ah(async (req, res) => {
  const { password } = await validate(yup.object({
    password: passwordRule(yup.string().required('Enter a new password')),
  }), req.body);
  const s = await getSettingsDoc();
  s.set('advanced', { passwordHash: await hashAdvancedPassword(password!), changedAt: new Date() });
  await s.save();
  res.json({ ok: true });
}));
