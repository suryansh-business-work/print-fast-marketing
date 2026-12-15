import fs from 'node:fs';
import os from 'node:os';
import { Router } from 'express';
import mongoose from 'mongoose';
import * as yup from 'yup';
import { getSettingsDoc, serializeSettings } from '../models/Setting.js';
import { ah, validate } from '../lib/http.js';
import { encryptSecret } from '../lib/crypto.js';
import { sendMail } from '../lib/mailer.js';
import { testEmail } from '../lib/emails.js';
import { dirUsage } from '../lib/uploads.js';
import { config } from '../config.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth, requirePermission('settings'));

settingsRouter.get('/', ah(async (_req, res) => {
  res.json({ settings: serializeSettings(await getSettingsDoc()) });
}));

settingsRouter.put('/general', ah(async (req, res) => {
  const body = await validate(yup.object({
    siteName: yup.string().trim().required('Site name is required').max(80),
    adminEmail: yup.string().trim().lowercase().email('Enter a valid e-mail').required('Admin e-mail is required'),
    notifyOnSubmission: yup.boolean().default(true),
  }), req.body);
  const s = await getSettingsDoc();
  s.set('general', body);
  await s.save();
  res.json({ settings: serializeSettings(s) });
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

async function disk(p: string) {
  try {
    const s = await fs.promises.statfs(p);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { path: p, total, free, used: total - free };
  } catch {
    return { path: p, total: 0, free: 0, used: 0 };
  }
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
      disk: await disk(config.uploadsDir),
      uploads: dirUsage(config.uploadsDir),
      database,
      process: { node: process.version, uptime: Math.round(process.uptime()), rss: mem.rss, heapUsed: mem.heapUsed },
      os: { hostname: os.hostname(), platform: `${os.platform()} ${os.arch()}`, release: os.release(), uptime: Math.round(os.uptime()) },
    },
  });
}));
