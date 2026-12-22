import { Router } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { Submission } from '../models/Submission.js';
import { ah, HttpError } from '../lib/http.js';
import { plainText } from '../lib/sanitize.js';
import { loadSmtp, sendMail } from '../lib/mailer.js';
import { submissionEmail, submissionReceiptEmail } from '../lib/emails.js';
import { loadFormSettings, submitterEmail } from '../lib/formSettings.js';
import { featureOn } from '../lib/features.js';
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

  // E-mail after responding — a slow or broken SMTP server must never hold up a visitor.
  // Settings → Form submissions decides who gets what; the two mails fail independently.
  try {
    const mail = await loadFormSettings();
    // Each part is a switch in Settings → Advanced (forms.notifications.*).
    if (!mail.enabled || !featureOn('forms.notifications')) return;
    const visitor = submitterEmail(fields);
    const smtp = await loadSmtp();

    const jobs: Array<{ what: string; run: () => Promise<unknown> }> = [];
    if (mail.recipients.length && featureOn('forms.notifications.recipients')) {
      jobs.push({
        what: 'team notification',
        run: () =>
          sendMail(
            {
              to: mail.recipients,
              replyTo: mail.replyToSubmitter && featureOn('forms.notifications.replyTo') ? visitor : undefined,
              ...submissionEmail({ form, fields, pageUrl: submission.pageUrl, id: String(submission._id) }),
            },
            smtp,
          ),
      });
    }
    if (mail.confirmSubmitter && visitor && featureOn('forms.notifications.visitorConfirm')) {
      jobs.push({
        what: 'visitor confirmation',
        run: () => sendMail({ to: visitor, ...submissionReceiptEmail({ subject: mail.confirmSubject, message: mail.confirmMessage }) }, smtp),
      });
    }
    const results = await Promise.allSettled(jobs.map((j) => j.run()));
    results.forEach((r, i) => {
      if (r.status === 'rejected') console.error(`[cms] submission ${jobs[i].what} failed:`, (r.reason as Error).message);
    });
  } catch (err) {
    console.error('[cms] submission e-mail failed:', (err as Error).message);
  }
}));
