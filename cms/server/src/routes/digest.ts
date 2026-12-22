import { Router } from 'express';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireFeature } from '../lib/features.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { preferencesNow } from '../lib/preferences.js';
import { loadSmtp } from '../lib/mailer.js';
import { decryptSecret } from '../lib/crypto.js';
import { getSettingsDoc } from '../models/Setting.js';
import {
  buildDigestContent, digestSchema, loadDigest, nextScheduled, publicDigest, recordDigestRun, runDigest, saveDigest,
  slackAuthTest, slackChannels, slackWebhookPost,
} from '../lib/digest.js';

/** Settings → Reports (dashboard by email and Slack). Mounted at /api/cms/settings/digest. */
export const digestRouter = Router();
digestRouter.use(requireAuth, requirePermission('settings'), requireFeature('digest'));

async function overview() {
  const d = await loadDigest();
  const smtp = await loadSmtp();
  const tz = preferencesNow().locale.timeZone || 'UTC';
  return {
    digest: publicDigest(d),
    smtpReady: !!(smtp.host && smtp.fromEmail),
    timeZone: tz,
    nextRun: d.enabled ? new Date(nextScheduled(d, tz)).toISOString() : null,
  };
}

digestRouter.get('/', ah(async (_req, res) => {
  res.json(await overview());
}));

digestRouter.put('/', ah(async (req, res) => {
  const input = await validate(digestSchema, req.body);
  await saveDigest(input);
  res.json(await overview());
}));

/** What the report looks like with the settings on screen (not saved). */
digestRouter.post('/preview', requireFeature('digest.preview'), ah(async (req, res) => {
  const input = await validate(digestSchema, req.body);
  const saved = await loadDigest();
  const cfg = { ...saved, days: input.days as 7 | 30 | 90, sections: input.sections as typeof saved.sections, email: { ...saved.email, subjectPrefix: input.email.subjectPrefix || 'PrintFast report' } };
  const siteName = ((await getSettingsDoc()).general?.siteName as string) || 'PrintFast';
  const c = await buildDigestContent(cfg, siteName);
  res.json({ subject: c.subject, html: c.html, text: c.text });
}));

/** Send now: to everyone configured, or only to the signed-in admin as a test. */
digestRouter.post('/send', requireFeature('digest.sendNow'), ah(async (req, res) => {
  const input = await validate(yup.object({ target: yup.string().oneOf(['all', 'me']).default('all') }), req.body ?? {});
  const cfg = await loadDigest();
  const run = await runDigest(cfg, input.target === 'me' ? { trigger: 'test', onlyTo: req.admin!.email } : { trigger: 'manual' });
  if (input.target === 'all') await recordDigestRun(run);
  res.json({ run, ...(await overview()) });
}));

const tokenBody = yup.object({ botToken: yup.string().trim().max(300).default('') });

/** Channels the bot can see; a typed token is tried without saving it. */
digestRouter.post('/slack/channels', requireFeature('digest.slack'), ah(async (req, res) => {
  const input = await validate(tokenBody, req.body ?? {});
  const token = input.botToken || decryptSecret((await loadDigest()).slack.botTokenEnc);
  if (!token) throw new HttpError(400, 'Paste the Slack bot token first', { 'slack.botToken': 'Paste the bot token' });
  if (!/^xoxb-[\w-]+$/.test(token)) throw new HttpError(400, 'A Slack bot token starts with xoxb-', { 'slack.botToken': 'A bot token starts with xoxb-' });
  const [who, channels] = await Promise.all([slackAuthTest(token), slackChannels(token)]);
  res.json({ ...who, channels });
}));

/** Webhook: posts a short hello. */
digestRouter.post('/slack/webhook-test', requireFeature('digest.slack'), ah(async (req, res) => {
  const input = await validate(yup.object({ webhookUrl: yup.string().trim().max(400).default('') }), req.body ?? {});
  const url = input.webhookUrl || decryptSecret((await loadDigest()).slack.webhookEnc);
  if (!url) throw new HttpError(400, 'Paste the webhook link first', { 'slack.webhookUrl': 'Paste the webhook link' });
  await slackWebhookPost(url, { text: 'PrintFast CMS is connected to this channel. Reports will appear here.', blocks: [{ type: 'section', text: { type: 'mrkdwn', text: '✅ *PrintFast CMS is connected.* Reports will appear here.' } }] });
  res.json({ ok: true });
}));
