import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc, Setting } from '../models/Setting.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { HttpError } from './http.js';
import { featureOn } from './features.js';
import { loadSmtp, sendMail } from './mailer.js';
import { preferencesNow } from './preferences.js';
import { buildDashboard, type DashboardData } from '../routes/dashboard.js';

// Dashboard report by email and Slack, daily or weekly (Settings → Reports).
// Secrets (Slack bot token / webhook URL) are AES-256-GCM encrypted and never returned.

export const SECTION_KEYS = ['stats', 'insights', 'trend', 'forms', 'pages', 'recent'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

export interface DigestRun {
  at: string;
  trigger: 'schedule' | 'manual' | 'test';
  ok: boolean;
  email: { sent: number; error: string } | null;
  slack: { posted: number; error: string } | null;
}

export interface DigestSettings {
  enabled: boolean;
  frequency: 'daily' | 'weekly';
  /** 24-hour "HH:mm" in the site's time zone. */
  time: string;
  /** 0 = Sunday … 6 = Saturday; used when weekly. */
  weekday: number;
  /** Days the report looks back. */
  days: 7 | 30 | 90;
  sections: Record<SectionKey, boolean>;
  email: { enabled: boolean; recipients: string[]; subjectPrefix: string };
  slack: {
    enabled: boolean;
    mode: 'bot' | 'webhook';
    botTokenEnc: string;
    webhookEnc: string;
    channels: Array<{ id: string; name: string }>;
  };
  lastClaim: string;
  lastRun: DigestRun | null;
}

export const DEFAULT_DIGEST: DigestSettings = {
  enabled: false,
  frequency: 'weekly',
  time: '09:00',
  weekday: 1,
  days: 7,
  sections: { stats: true, insights: true, trend: true, forms: true, pages: true, recent: false },
  email: { enabled: true, recipients: [], subjectPrefix: 'PrintFast report' },
  slack: { enabled: false, mode: 'bot', botTokenEnc: '', webhookEnc: '', channels: [] },
  lastClaim: '',
  lastRun: null,
};

const WEBHOOK_RE = /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[\w/-]+$/;

export const digestSchema = yup.object({
  enabled: yup.boolean().default(false),
  frequency: yup.string().oneOf(['daily', 'weekly']).default('weekly'),
  time: yup.string().matches(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:00').default('09:00'),
  weekday: yup.number().integer().min(0).max(6).default(1),
  days: yup.number().oneOf([7, 30, 90]).default(7),
  sections: yup
    .object(Object.fromEntries(SECTION_KEYS.map((k) => [k, yup.boolean().default(DEFAULT_DIGEST.sections[k])])))
    .default({}),
  email: yup
    .object({
      enabled: yup.boolean().default(true),
      recipients: yup
        .array(yup.string().trim().lowercase().email('Enter a valid email address').max(200).required())
        .max(20, 'Up to 20 recipients')
        .default([]),
      subjectPrefix: yup.string().trim().max(80).default('PrintFast report'),
    })
    .default({}),
  slack: yup
    .object({
      enabled: yup.boolean().default(false),
      mode: yup.string().oneOf(['bot', 'webhook']).default('bot'),
      /** Only sent when changed; empty keeps the saved one. */
      botToken: yup.string().trim().max(300).default('').test('bot', 'A Slack bot token starts with xoxb-', (v) => !v || /^xoxb-[\w-]+$/.test(v)),
      webhookUrl: yup.string().trim().max(400).default('').test('hook', 'Use the full https://hooks.slack.com/… link', (v) => !v || WEBHOOK_RE.test(v)),
      channels: yup
        .array(yup.object({ id: yup.string().matches(/^[CGD][A-Z0-9]{6,}$/, 'Not a Slack channel id').required(), name: yup.string().max(120).default('') }))
        .max(10, 'Up to 10 channels')
        .default([]),
    })
    .default({}),
});

export async function loadDigest(): Promise<DigestSettings> {
  const raw = ((await getSettingsDoc()) as unknown as { digest?: Partial<DigestSettings> | null }).digest ?? {};
  return {
    ...DEFAULT_DIGEST,
    ...raw,
    sections: { ...DEFAULT_DIGEST.sections, ...(raw.sections ?? {}) },
    email: { ...DEFAULT_DIGEST.email, ...(raw.email ?? {}) },
    slack: { ...DEFAULT_DIGEST.slack, ...(raw.slack ?? {}) },
  };
}

export async function saveDigest(input: yup.InferType<typeof digestSchema>): Promise<DigestSettings> {
  const cur = await loadDigest();
  const botToken = input.slack.botToken || '';
  const webhook = input.slack.webhookUrl || '';
  const next: DigestSettings = {
    enabled: input.enabled,
    frequency: input.frequency as DigestSettings['frequency'],
    time: input.time,
    weekday: input.weekday,
    days: input.days as DigestSettings['days'],
    sections: input.sections as DigestSettings['sections'],
    email: { enabled: input.email.enabled, recipients: Array.from(new Set(input.email.recipients)), subjectPrefix: input.email.subjectPrefix || 'PrintFast report' },
    slack: {
      enabled: input.slack.enabled,
      mode: input.slack.mode as 'bot' | 'webhook',
      botTokenEnc: botToken ? encryptSecret(botToken) : cur.slack.botTokenEnc,
      webhookEnc: webhook ? encryptSecret(webhook) : cur.slack.webhookEnc,
      channels: input.slack.channels.map((c) => ({ id: c.id, name: c.name ?? '' })),
    },
    // A changed schedule must not look "already sent".
    lastClaim: input.time !== cur.time || input.frequency !== cur.frequency || input.weekday !== cur.weekday ? '' : cur.lastClaim,
    lastRun: cur.lastRun,
  };
  if (next.enabled && !(next.email.enabled && next.email.recipients.length) && !next.slack.enabled) {
    throw new HttpError(400, 'Choose where to send the report: add an email recipient or switch Slack on', { 'email.recipients': 'Add at least one recipient, or use Slack' });
  }
  if (next.enabled && next.slack.enabled) {
    if (next.slack.mode === 'bot' && !next.slack.botTokenEnc) throw new HttpError(400, 'Add the Slack bot token first', { 'slack.botToken': 'Add the bot token' });
    if (next.slack.mode === 'bot' && !next.slack.channels.length) throw new HttpError(400, 'Choose at least one Slack channel', { 'slack.channels': 'Choose a channel' });
    if (next.slack.mode === 'webhook' && !next.slack.webhookEnc) throw new HttpError(400, 'Add the Slack webhook URL first', { 'slack.webhookUrl': 'Add the webhook URL' });
  }
  const doc = await getSettingsDoc();
  (doc as unknown as { digest: DigestSettings }).digest = next;
  doc.markModified('digest');
  await doc.save();
  return next;
}

export const publicDigest = (d: DigestSettings) => ({
  enabled: d.enabled,
  frequency: d.frequency,
  time: d.time,
  weekday: d.weekday,
  days: d.days,
  sections: d.sections,
  email: d.email,
  slack: { enabled: d.slack.enabled, mode: d.slack.mode, hasBotToken: !!d.slack.botTokenEnc, hasWebhook: !!d.slack.webhookEnc, channels: d.slack.channels },
  lastRun: d.lastRun,
});

// ---------------------------------------------------------------------------
// Time: the schedule runs on the site's time zone (Settings → Site preferences).
// ---------------------------------------------------------------------------
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

function zoneParts(at: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

/** The instant at which the wall clock in `tz` reads y-mo-d h:mi. */
function zonedInstant(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(guess, tz);
    const shown = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    guess += asUtc - shown;
  }
  return guess;
}

type Schedule = Pick<DigestSettings, 'frequency' | 'time' | 'weekday'>;

/** The latest scheduled moment that is not in the future. */
export function latestScheduled(d: Schedule, tz: string, now = Date.now()): number {
  const [h, mi] = d.time.split(':').map(Number);
  for (let back = 0; back < 9; back++) {
    const p = zoneParts(now - back * DAY, tz);
    if (d.frequency === 'weekly' && p.wd !== d.weekday) continue;
    const at = zonedInstant(p.y, p.mo, p.d, h, mi, tz);
    if (at <= now) return at;
  }
  return now;
}

/** The next scheduled moment after `now`. */
export function nextScheduled(d: Schedule, tz: string, now = Date.now()): number {
  const [h, mi] = d.time.split(':').map(Number);
  for (let ahead = 0; ahead < 9; ahead++) {
    const p = zoneParts(now + ahead * DAY, tz);
    if (d.frequency === 'weekly' && p.wd !== d.weekday) continue;
    const at = zonedInstant(p.y, p.mo, p.d, h, mi, tz);
    if (at > now) return at;
  }
  return now + DAY;
}

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const num = (n: number) => n.toLocaleString('en-US');
const TONE = {
  critical: { bg: '#fdecec', bar: '#c62828', label: 'Needs action' },
  warning: { bg: '#fff4e0', bar: '#e08a00', label: 'Heads up' },
  info: { bg: '#eaf2fc', bar: '#2c6fbb', label: 'Good to know' },
  good: { bg: '#e8f6ec', bar: '#2e7d32', label: 'All good' },
} as const;

const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null);
const arrow = (c: number | null) => (c === null ? '' : c === 0 ? 'no change' : `${c > 0 ? '▲' : '▼'} ${Math.abs(c)}%`);
const spark = (vals: number[]) => {
  const bars = '▁▂▃▄▅▆▇█';
  const max = Math.max(...vals, 1);
  return vals.map((v) => bars[Math.min(7, Math.floor((v / max) * 7.999))]).join('');
};

export interface DigestContent {
  subject: string;
  html: string;
  text: string;
  slack: { text: string; blocks: unknown[] };
}

const rangeLabel = (d: DashboardData) => {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: d.range.timeZone, day: 'numeric', month: 'short' });
  return `${fmt.format(new Date(d.range.from))} – ${fmt.format(new Date(d.range.to))}`;
};

export async function buildDigestContent(cfg: DigestSettings, siteName: string): Promise<DigestContent> {
  const data = await buildDashboard(cfg.days, { blogs: true, forms: true, pages: true, settings: true });
  const S = cfg.sections;
  const admin = `${config.publicUrl}/admin/`;
  const label = `Last ${cfg.days} days`;
  const when = rangeLabel(data);
  const subject = `${cfg.email.subjectPrefix || 'PrintFast report'}: ${label.toLowerCase()} (${when})`;
  const subs = data.submissions;
  const subChange = change(subs.inRange, subs.previous);
  const daily = data.charts.submissionsByDay?.map((x) => x.count) ?? [];
  const peak = data.charts.submissionsByDay?.reduce((a, b) => (b.count > a.count ? b : a), { date: '', count: 0 });
  const forms = (data.charts.submissionsByForm ?? []).slice(0, 5);
  const topPages = (data.charts.topPages ?? []).slice(0, 5);
  const insights = data.insights.slice(0, 6);

  // ---- HTML (inline styles: mail clients ignore <style>) ----
  const tile = (value: string, name: string, sub = '') =>
    `<td style="padding:6px;width:25%"><div style="background:#f6f7f9;border-radius:10px;padding:14px 12px;text-align:center"><div style="font-size:26px;font-weight:700;color:#0b2a4a">${esc(value)}</div><div style="font-size:12px;color:#677188;margin-top:2px">${esc(name)}</div>${sub ? `<div style="font-size:11px;color:#677188;margin-top:2px">${esc(sub)}</div>` : ''}</div></td>`;
  const heading = (t: string) => `<h2 style="font-size:15px;margin:26px 0 10px;color:#0b2a4a;border-bottom:1px solid #eceef2;padding-bottom:6px">${esc(t)}</h2>`;
  const barRows = (rows: Array<{ name: string; n: number }>) => {
    const max = Math.max(...rows.map((r) => r.n), 1);
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows
      .map((r) => `<tr><td style="padding:4px 8px 4px 0;font-size:13px;color:#2b3447;width:46%;word-break:break-all">${esc(r.name)}</td><td style="padding:4px 0"><div style="background:#e8242f;height:10px;border-radius:5px;width:${Math.max(4, Math.round((r.n / max) * 100))}%"></div></td><td style="padding:4px 0 4px 8px;font-size:13px;font-weight:700;text-align:right;width:36px">${num(r.n)}</td></tr>`)
      .join('')}</table>`;
  };

  let body = '';
  if (S.stats) {
    body += `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 -6px"><tr>${tile(num(subs.inRange), 'Submissions', arrow(subChange) ? `${arrow(subChange)} vs previous ${cfg.days} days` : '')}${tile(num(subs.unread), 'Unread', 'in the inbox')}${tile(num(data.posts.publishedInRange), 'Posts published')}${tile(num(data.pages?.publishedInRange ?? 0), 'Pages published')}</tr></table>`;
  }
  if (S.insights && insights.length) {
    body += heading('What needs your eye');
    body += insights
      .map((i) => {
        const t = TONE[i.tone];
        return `<div style="background:${t.bg};border-left:4px solid ${t.bar};border-radius:6px;padding:10px 12px;margin:0 0 8px"><div style="font-size:11px;font-weight:700;color:${t.bar};text-transform:uppercase;letter-spacing:.04em">${t.label}</div><div style="font-size:14px;font-weight:600;color:#0b2a4a;margin-top:2px">${esc(i.title)}</div><div style="font-size:13px;color:#2b3447;margin-top:2px">${esc(i.detail)}</div></div>`;
      })
      .join('');
  }
  if (S.trend && daily.length) {
    body += heading('Submissions over time');
    body += `<div style="font-family:Consolas,Menlo,monospace;font-size:22px;letter-spacing:1px;color:#e8242f;line-height:1.1;word-break:break-all">${esc(spark(daily))}</div><div style="font-size:12px;color:#677188;margin-top:4px">${num(daily.reduce((a, b) => a + b, 0))} in total${peak && peak.count ? `. Busiest day: ${esc(peak.date)} (${num(peak.count)})` : ''}.</div>`;
  }
  if (S.forms && forms.length) {
    body += heading('Submissions by form');
    body += barRows(forms.map((f) => ({ name: f.form, n: f.count })));
  }
  if (S.pages && topPages.length) {
    body += heading('Pages that bring enquiries');
    body += barRows(topPages.map((p) => ({ name: p.path, n: p.count })));
  }
  if (S.recent && data.recentSubmissions.length) {
    body += heading('Latest submissions');
    body += data.recentSubmissions
      .slice(0, 5)
      .map((s) => {
        const f = s.fields as Record<string, unknown>;
        const who = String(f.name ?? f.fullName ?? f.email ?? 'Someone');
        return `<div style="font-size:13px;color:#2b3447;padding:4px 0;border-bottom:1px solid #f0f1f4"><strong>${esc(who.slice(0, 60))}</strong> · ${esc(s.form)} · ${esc(new Date(s.createdAt).toLocaleString('en-GB', { timeZone: data.range.timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</div>`;
      })
      .join('');
  }

  const html = `<!doctype html><html><body style="margin:0;background:#eef0f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#0b2a4a;padding:22px 26px"><div style="color:#fff;font-size:20px;font-weight:700">${esc(siteName)} report</div><div style="color:#c9d3e3;font-size:13px;margin-top:4px">${esc(label)} · ${esc(when)}</div></td></tr>
<tr><td style="padding:20px 26px 26px">${body || '<p style="color:#677188">Nothing is switched on for this report. Choose its sections in Settings → Reports.</p>'}
<p style="margin:28px 0 0"><a href="${esc(admin)}" style="display:inline-block;background:#e8242f;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px">Open the dashboard</a></p></td></tr>
<tr><td style="padding:14px 26px;background:#f6f7f9;font-size:11px;color:#677188">Sent automatically (${esc(cfg.frequency)}). Change or stop it in Settings → Reports in the admin.</td></tr>
</table></td></tr></table></body></html>`;

  // ---- plain text ----
  const lines: string[] = [`${siteName} report: ${label} (${when})`, ''];
  if (S.stats) {
    lines.push(`Submissions: ${num(subs.inRange)}${arrow(subChange) ? ` (${arrow(subChange)} vs previous ${cfg.days} days)` : ''}`, `Unread: ${num(subs.unread)}`, `Posts published: ${num(data.posts.publishedInRange)}`, `Pages published: ${num(data.pages?.publishedInRange ?? 0)}`, '');
  }
  if (S.insights && insights.length) lines.push('What needs your eye:', ...insights.map((i) => `- [${TONE[i.tone].label}] ${i.title}. ${i.detail}`), '');
  if (S.trend && daily.length) lines.push(`Submissions over time: ${spark(daily)} (${num(daily.reduce((a, b) => a + b, 0))} total)`, '');
  if (S.forms && forms.length) lines.push('By form:', ...forms.map((f) => `- ${f.form}: ${num(f.count)}`), '');
  if (S.pages && topPages.length) lines.push('Pages that bring enquiries:', ...topPages.map((p) => `- ${p.path}: ${num(p.count)}`), '');
  lines.push(`Dashboard: ${admin}`);

  // ---- Slack ----
  const mk = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const icon: Record<string, string> = { critical: '🔴', warning: '🟠', info: '🔵', good: '🟢' };
  const blocks: unknown[] = [
    { type: 'header', text: { type: 'plain_text', text: `${siteName} report`.slice(0, 150) } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: `${label} · ${when}` }] },
  ];
  if (S.stats) {
    blocks.push({
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Submissions*\n${num(subs.inRange)}${arrow(subChange) ? `  _${arrow(subChange)}_` : ''}` },
        { type: 'mrkdwn', text: `*Unread*\n${num(subs.unread)}` },
        { type: 'mrkdwn', text: `*Posts published*\n${num(data.posts.publishedInRange)}` },
        { type: 'mrkdwn', text: `*Pages published*\n${num(data.pages?.publishedInRange ?? 0)}` },
      ],
    });
  }
  if (S.insights && insights.length) {
    blocks.push({ type: 'divider' }, { type: 'section', text: { type: 'mrkdwn', text: ('*What needs your eye*\n' + insights.map((i) => `${icon[i.tone]} *${mk(i.title)}*\n      ${mk(i.detail)}`).join('\n')).slice(0, 2900) } });
  }
  if (S.trend && daily.length) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Submissions over time*\n\`${spark(daily)}\`  ${num(daily.reduce((a, b) => a + b, 0))} total` } });
  if (S.forms && forms.length) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '*By form*\n' + forms.map((f) => `• ${mk(f.form)}: *${num(f.count)}*`).join('\n') } });
  if (S.pages && topPages.length) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '*Pages that bring enquiries*\n' + topPages.map((p) => `• ${mk(p.path)}: *${num(p.count)}*`).join('\n') } });
  blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open the dashboard' }, url: admin }] });

  return { subject, html, text: lines.join('\n'), slack: { text: `${siteName} report: ${label} (${when}). Submissions: ${num(subs.inRange)}, unread: ${num(subs.unread)}.`, blocks } };
}

// ---------------------------------------------------------------------------
// Slack (fixed hosts only)
// ---------------------------------------------------------------------------
const SLACK = 'https://slack.com/api';

const slackError = (code: string) =>
  ({
    invalid_auth: 'Slack did not accept this token',
    not_authed: 'Slack did not accept this token',
    token_revoked: 'This Slack token was revoked',
    account_inactive: 'This Slack token belongs to a deactivated account',
    channel_not_found: 'Slack could not find that channel. Invite the bot to it, or pick another',
    not_in_channel: 'The bot is not in that channel. Invite it with /invite @name',
    is_archived: 'That Slack channel is archived',
    missing_scope: 'The bot token is missing a permission (chat:write, channels:read, groups:read)',
    ratelimited: 'Slack asked us to slow down; try again in a minute',
  })[code] ?? `Slack said: ${code}`;

async function slackCall(token: string, method: string, body?: Record<string, unknown>, get = false) {
  const url = get && body ? `${SLACK}/${method}?${new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]))}` : `${SLACK}/${method}`;
  const res = await fetch(url, {
    method: get ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${token}`, ...(get ? {} : { 'content-type': 'application/json; charset=utf-8' }) },
    body: get ? undefined : JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & Record<string, unknown>;
  if (!json.ok) throw new HttpError(400, slackError(String(json.error ?? res.status)));
  return json;
}

export async function slackAuthTest(token: string) {
  const r = await slackCall(token, 'auth.test');
  return { team: String(r.team ?? ''), bot: String(r.user ?? '') };
}

/** Public and private channels the bot can see (it can only post where it is a member, or where it can join). */
export async function slackChannels(token: string) {
  const out: Array<{ id: string; name: string; private: boolean; member: boolean }> = [];
  let cursor = '';
  for (let page = 0; page < 6; page++) {
    const r = (await slackCall(token, 'conversations.list', { types: 'public_channel,private_channel', exclude_archived: 'true', limit: 200, ...(cursor ? { cursor } : {}) }, true)) as unknown as {
      channels?: Array<{ id: string; name: string; is_private?: boolean; is_member?: boolean }>;
      response_metadata?: { next_cursor?: string };
    };
    for (const c of r.channels ?? []) out.push({ id: c.id, name: c.name, private: !!c.is_private, member: !!c.is_member });
    cursor = r.response_metadata?.next_cursor ?? '';
    if (!cursor) break;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function slackPost(token: string, channel: string, content: DigestContent['slack']) {
  const post = () => slackCall(token, 'chat.postMessage', { channel, text: content.text, blocks: content.blocks, unfurl_links: false });
  try {
    await post();
  } catch (err) {
    // A public channel the bot has not joined: join it once and retry.
    if (err instanceof HttpError && /not in that channel/.test(err.message)) {
      await slackCall(token, 'conversations.join', { channel }).catch(() => {
        throw err;
      });
      await post();
    } else throw err;
  }
}

export async function slackWebhookPost(url: string, content: DigestContent['slack']) {
  if (!WEBHOOK_RE.test(url)) throw new HttpError(400, 'That is not a Slack webhook link');
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: content.text, blocks: content.blocks }), signal: AbortSignal.timeout(20_000), redirect: 'error' });
  if (!res.ok) throw new HttpError(400, `Slack webhook answered ${res.status}: ${(await res.text()).slice(0, 80)}`);
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
export interface SendOptions {
  trigger: DigestRun['trigger'];
  /** Only this address (a test to yourself); Slack is skipped. */
  onlyTo?: string;
}

export async function runDigest(cfg: DigestSettings, opts: SendOptions): Promise<DigestRun> {
  const siteName = ((await getSettingsDoc()).general?.siteName as string) || 'PrintFast';
  const content = await buildDigestContent(cfg, siteName);
  const run: DigestRun = { at: new Date().toISOString(), trigger: opts.trigger, ok: true, email: null, slack: null };

  const emailOn = featureOn('digest.email') && (opts.onlyTo ? true : cfg.email.enabled);
  const to = opts.onlyTo ? [opts.onlyTo] : cfg.email.recipients;
  if (emailOn && to.length) {
    try {
      const smtp = await loadSmtp();
      await sendMail({ to, subject: opts.trigger === 'test' ? `[Test] ${content.subject}` : content.subject, html: content.html, text: content.text }, smtp);
      run.email = { sent: to.length, error: '' };
    } catch (err) {
      run.ok = false;
      run.email = { sent: 0, error: err instanceof Error ? err.message : 'Email failed' };
    }
  }

  if (!opts.onlyTo && featureOn('digest.slack') && cfg.slack.enabled) {
    let posted = 0;
    const errors: string[] = [];
    try {
      if (cfg.slack.mode === 'webhook') {
        await slackWebhookPost(decryptSecret(cfg.slack.webhookEnc), content.slack);
        posted = 1;
      } else {
        const token = decryptSecret(cfg.slack.botTokenEnc);
        if (!token) throw new HttpError(400, 'The Slack token is missing');
        for (const ch of cfg.slack.channels) {
          try {
            await slackPost(token, ch.id, content.slack);
            posted++;
          } catch (err) {
            errors.push(`#${ch.name || ch.id}: ${err instanceof Error ? err.message : 'failed'}`);
          }
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Slack failed');
    }
    if (errors.length) run.ok = false;
    run.slack = { posted, error: errors.join('; ') };
  }
  if (!run.email && !run.slack) {
    run.ok = false;
    run.email = { sent: 0, error: 'There was nowhere to send it: add a recipient or switch Slack on' };
  }
  return run;
}

export async function recordDigestRun(run: DigestRun) {
  await Setting.updateOne({ key: 'main' }, { $set: { 'digest.lastRun': run } });
}

// ---------------------------------------------------------------------------
// Scheduler: checks every minute; each scheduled moment is claimed once (atomic), so a restart or
// a second instance never sends twice, and a run missed by more than 6 hours is skipped.
// ---------------------------------------------------------------------------
const GRACE_MS = 6 * 60 * MIN;

export async function digestTick() {
  if (!featureOn('digest') || !featureOn('digest.schedule')) return;
  const cfg = await loadDigest();
  if (!cfg.enabled) return;
  const tz = preferencesNow().locale.timeZone || 'UTC';
  const now = Date.now();
  const due = latestScheduled(cfg, tz, now);
  if (now - due > GRACE_MS) return;
  const marker = new Date(due).toISOString();
  if (cfg.lastClaim === marker) return;
  const claimed = await Setting.updateOne({ key: 'main', 'digest.lastClaim': { $ne: marker } }, { $set: { 'digest.lastClaim': marker } });
  if (!claimed.modifiedCount) return;
  try {
    await recordDigestRun(await runDigest(cfg, { trigger: 'schedule' }));
  } catch (err) {
    console.error('[digest] scheduled report failed:', err instanceof Error ? err.message : err);
    await recordDigestRun({ at: new Date().toISOString(), trigger: 'schedule', ok: false, email: { sent: 0, error: err instanceof Error ? err.message : 'failed' }, slack: null });
  }
}

export function startDigestScheduler() {
  setTimeout(() => void digestTick().catch(() => {}), 20_000).unref();
  setInterval(() => void digestTick().catch((e) => console.error('[digest] tick failed:', e instanceof Error ? e.message : e)), MIN).unref();
}
