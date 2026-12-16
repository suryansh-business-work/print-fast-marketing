import { Router } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { Submission } from '../models/Submission.js';
import { getSettingsDoc } from '../models/Setting.js';
import { ah, HttpError } from '../lib/http.js';
import { plainText } from '../lib/sanitize.js';
import { sendMail } from '../lib/mailer.js';
import { submissionEmail } from '../lib/emails.js';
import { config } from '../config.js';
import { isCustomServeOrigin } from '../lib/domains.js';

// Public intake for every website form. The sites still post to Zoho as before;
// this is the copy the admin portal shows under "Form submissions".
export const formsRouter = Router();

formsRouter.use(
  cors({
    // Plus custom domains that serve a website (Settings → Domains).
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin.replace(/\/+$/, '')) || isCustomServeOrigin(origin)),
    methods: ['POST', 'OPTIONS'],
    credentials: false,
    maxAge: 86400,
  }),
);

const limiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many submissions. Please try again later.' } });

const META_KEYS = new Set(['_hp', 'pageUrl', 'referrer', 'fields']);

formsRouter.post('/:form', limiter, ah(async (req, res) => {
  const form = String(req.params.form).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(form)) throw new HttpError(400, 'Unknown form');

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (typeof body._hp === 'string' && body._hp.trim()) return res.status(204).end(); // bot

  const source = body.fields && typeof body.fields === 'object' ? (body.fields as Record<string, unknown>) : body;
  const fields: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(source).slice(0, 60)) {
    if (source === body && META_KEYS.has(rawKey)) continue;
    const key = plainText(rawKey, 100).replace(/[.$]/g, '_').trim();
    if (!key) continue;
    const value = Array.isArray(rawVal) ? rawVal.map(String).join(', ') : rawVal == null ? '' : String(rawVal);
    fields[key] = plainText(value, 5000).trim();
  }
  if (!Object.values(fields).some(Boolean)) throw new HttpError(400, 'The form was empty');

  const submission = await Submission.create({
    form,
    fields,
    pageUrl: plainText(String(body.pageUrl ?? req.get('referer') ?? ''), 1000),
    referrer: plainText(String(body.referrer ?? ''), 1000),
    ip: req.ip ?? '',
    userAgent: plainText(req.get('user-agent') ?? '', 500),
    searchText: Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n').slice(0, 20000),
  });
  res.status(204).end();

  // Notify after responding — a slow or broken SMTP server must never hold up a visitor.
  try {
    const settings = await getSettingsDoc();
    if (settings.general?.notifyOnSubmission && settings.general.adminEmail) {
      const replyTo = Object.entries(fields).find(([k, v]) => /e-?mail/i.test(k) && /@/.test(v))?.[1];
      await sendMail({
        to: settings.general.adminEmail,
        replyTo,
        ...submissionEmail({ form, fields, pageUrl: submission.pageUrl, id: String(submission._id) }),
      });
    }
  } catch (err) {
    console.error('[cms] submission notification failed:', (err as Error).message);
  }
}));
