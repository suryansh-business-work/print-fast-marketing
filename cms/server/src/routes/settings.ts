import fs from 'node:fs';
import os from 'node:os';
import { Router } from 'express';
import mongoose from 'mongoose';
import * as yup from 'yup';
import { getSettingsDoc, serializeSettings } from '../models/Setting.js';
import { ah, HttpError, validate } from '../lib/http.js';
import { encryptSecret } from '../lib/crypto.js';
import { sendMail } from '../lib/mailer.js';
import { submissionEmail, testEmail } from '../lib/emails.js';
import { formSettingsSchema, resolveFormSettings } from '../lib/formSettings.js';
import { featureOn, requireFeature } from '../lib/features.js';
import { diskStats, dirUsage } from '../lib/uploads.js';
import { config } from '../config.js';
import { invalidateSeo, loadSeoState } from '../lib/seo.js';
import { seoSettingsSchema, trackingSchema } from '../lib/seoSchema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth, requirePermission('settings'));

settingsRouter.get('/', ah(async (_req, res) => {
  res.json({ settings: serializeSettings(await getSettingsDoc()) });
}));

// --- SEO & GEO, tracking (applied to every site page by lib/seo.ts) --------------
settingsRouter.get('/seo', ah(async (_req, res) => {
  res.json({ seo: (await loadSeoState(true)).seo });
}));
settingsRouter.put('/seo', ah(async (req, res) => {
  const seo = await validate(seoSettingsSchema, req.body);
  const s = await getSettingsDoc();
  s.set('seo', seo);
  s.markModified('seo');
  await s.save();
  await invalidateSeo();
  res.json({ seo: (await loadSeoState()).seo });
}));
settingsRouter.get('/tracking', ah(async (_req, res) => {
  res.json({ tracking: (await loadSeoState(true)).tracking });
}));
settingsRouter.put('/tracking', ah(async (req, res) => {
  const tracking = await validate(trackingSchema, req.body);
  const s = await getSettingsDoc();
  s.set('tracking', tracking);
  s.markModified('tracking');
  await s.save();
  await invalidateSeo();
  res.json({ tracking: (await loadSeoState()).tracking });
}));

settingsRouter.put('/general', ah(async (req, res) => {
  const body = await validate(yup.object({
    siteName: yup.string().trim().required('Site name is required').max(80),
    adminEmail: yup.string().trim().lowercase().email('Enter a valid e-mail').required('Admin e-mail is required'),
  }), req.body);
  const s = await getSettingsDoc();
  // Path by path: general.notifyOnSubmission (legacy) must survive until Form submissions is saved.
  s.set('general.siteName', body.siteName);
  s.set('general.adminEmail', body.adminEmail);
  await s.save();
  res.json({ settings: serializeSettings(s) });
}));

// --- Form submissions: who gets an e-mail for each website form (lib/formSettings.ts) ---------
const formsPayload = (s: Awaited<ReturnType<typeof getSettingsDoc>>) => ({
  forms: resolveFormSettings(s),
  smtpConfigured: Boolean(s.smtp?.host && (s.smtp?.fromEmail || s.smtp?.user)),
});

settingsRouter.get('/forms', requireFeature('forms.notifications'), ah(async (_req, res) => {
  res.json(formsPayload(await getSettingsDoc()));
}));

settingsRouter.put('/forms', requireFeature('forms.notifications'), ah(async (req, res) => {
  const body = await validate(formSettingsSchema, req.body);
  const s = await getSettingsDoc();
  const cur = resolveFormSettings(s);
  // A part switched off in Settings → Advanced keeps what is saved.
  if (!featureOn('forms.notifications.recipients')) body.recipients = cur.recipients;
  if (!featureOn('forms.notifications.replyTo')) body.replyToSubmitter = cur.replyToSubmitter;
  if (!featureOn('forms.notifications.visitorConfirm')) Object.assign(body, { confirmSubmitter: cur.confirmSubmitter, confirmSubject: cur.confirmSubject, confirmMessage: cur.confirmMessage });
  s.set('forms', body);
  s.markModified('forms');
  await s.save();
  res.json(formsPayload(s));
}));

/** Sends a sample notification to the saved recipients, so the real path can be checked end to end. */
settingsRouter.post('/forms/test', requireFeature('forms.notifications.test'), ah(async (req, res) => {
  const { recipients } = resolveFormSettings(await getSettingsDoc());
  if (!recipients.length) throw new HttpError(400, 'Save at least one recipient first, then send the test.');
  const by = req.admin!.name || req.admin!.email;
  const info = await sendMail({
    to: recipients,
    ...submissionEmail({
      form: 'test',
      fields: { Name: 'Sample Visitor', Email: 'visitor@example.com', Message: `This is a test notification sent by ${by}. Real submissions look like this.` },
      pageUrl: '',
      id: '',
      test: true,
    }),
  });
  res.json({ ok: true, messageId: info.messageId, sentTo: recipients });
}));

settingsRouter.put('/smtp', ah(async (req, res) => {
  const body = await validate(yup.object({
    host: yup.string().trim().required('SMTP host is required').max(200),
    port: yup.number().typeError('Port must be a number').integer().min(1).max(65535).required('Port is required'),
    secure: yup.boolean().default(false),
    user: yup.string().trim().max(200).default(''),
    pass: yup.string().max(500).default(''),
    fromName: yup.string().trim().max(80).default('PrintFast'),
    fromEmail: yup.string().trim().lowercase().email('Enter a valid e-mail').required('From e-mail is required'),
  }), req.body);
  const s = await getSettingsDoc();
  const passEnc = body.pass ? encryptSecret(body.pass) : s.smtp?.passEnc ?? '';
  s.set('smtp', { host: body.host, port: body.port, secure: body.secure, user: body.user, fromName: body.fromName, fromEmail: body.fromEmail, passEnc });
  await s.save();
  res.json({ settings: serializeSettings(s) });
}));

settingsRouter.post('/smtp/test', ah(async (req, res) => {
  const { to } = await validate(yup.object({
    to: yup.string().trim().email('Enter a valid e-mail').required('Recipient is required'),
  }), req.body);
  const info = await sendMail({ to, ...testEmail({ by: req.admin!.name || req.admin!.email }) });
  res.json({ ok: true, messageId: info.messageId });
}));

function memory() {
  const total = os.totalmem();
  let free = os.freemem();
  // MemAvailable (not MemFree) is what "free" means to a person reading a dashboard.
  try {
    const m = /MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    if (m) free = Number(m[1]) * 1024;
  } catch {
    /* not Linux */
  }
  return { total, free, used: total - free };
}


settingsRouter.get('/server', ah(async (_req, res) => {
  const cpus = os.cpus();
  const load = os.loadavg().map((n) => Math.round(n * 100) / 100) as [number, number, number];
  let database = { name: mongoose.connection.name, collections: 0, objects: 0, dataSize: 0, storageSize: 0 };
  try {
    const st = await mongoose.connection.db!.stats();
    database = { name: st.db, collections: st.collections, objects: st.objects, dataSize: st.dataSize, storageSize: st.storageSize };
  } catch {
    /* stats need dbStats privilege; readWrite users have it on their own db */
  }
  const mem = process.memoryUsage();
  res.json({
    stats: {
      memory: memory(),
      cpu: { model: cpus[0]?.model?.trim() ?? 'unknown', cores: cpus.length, load },
      disk: await diskStats(config.uploadsDir),
      uploads: dirUsage(config.uploadsDir),
      database,
      process: { node: process.version, uptime: Math.round(process.uptime()), rss: mem.rss, heapUsed: mem.heapUsed },
      os: { hostname: os.hostname(), platform: `${os.platform()} ${os.arch()}`, release: os.release(), uptime: Math.round(os.uptime()) },
    },
  });
}));
