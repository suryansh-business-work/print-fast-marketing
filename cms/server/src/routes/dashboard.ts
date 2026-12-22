import { Router } from 'express';
import { Post, serializePost } from '../models/Post.js';
import { Page } from '../models/Page.js';
import { Submission, serializeSubmission } from '../models/Submission.js';
import { ah } from '../lib/http.js';
import { hasPermission, requireAuth } from '../middleware/auth.js';
import { blogEnabled, preferencesNow } from '../lib/preferences.js';
import { getSettingsDoc } from '../models/Setting.js';
import { resolveFormSettings } from '../lib/formSettings.js';
import { featureOn } from '../lib/features.js';
import { Revision } from '../models/Revision.js';
import { Media } from '../models/Media.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const DAY = 24 * 3600 * 1000;
const RANGES = [7, 30, 90] as const;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface Insight {
  id: string;
  /** critical and warning need attention; info is a fact worth knowing; good is a win. */
  tone: 'critical' | 'warning' | 'info' | 'good';
  title: string;
  detail: string;
  href?: string;
  hrefLabel?: string;
}
const TONE_ORDER: Record<Insight['tone'], number> = { critical: 0, warning: 1, info: 2, good: 3 };

const pretty = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

/** "2026-12-22" for an instant, as seen in the site's time zone. */
function dayKeyIn(timeZone: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (d: Date) => f.format(d);
}

/** The last `days` calendar days in the site's time zone, oldest first. */
function lastDays(days: number, timeZone: string): string[] {
  const key = dayKeyIn(timeZone);
  const out: string[] = [];
  const now = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    const k = key(new Date(now - i * DAY));
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

/** The last six months (oldest first) as "2026-07". */
function lastMonths(count: number, timeZone: string): string[] {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' });
  const out: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15));
    out.push(f.format(d).slice(0, 7));
  }
  return out;
}

/** "https://print-fast.com/pricing/?x=1" → "/pricing/" */
function pathOf(url: string) {
  try {
    return new URL(url, 'https://x.invalid').pathname || '/';
  } catch {
    return url.split(/[?#]/)[0] || '/';
  }
}

export interface DashboardAccess {
  blogs: boolean;
  forms: boolean;
  pages: boolean;
  settings: boolean;
}

/** The numbers, charts and insights of the dashboard for the last `days` days, limited to what `can` allows. Also used by the emailed / Slack report. */
export async function buildDashboard(asked: number, can: DashboardAccess) {
  const canBlogs = can.blogs;
  const canForms = can.forms;
  const canPages = can.pages;
  const canSettings = can.settings;

  // Settings → Advanced → Dashboard: each block is its own switch; a block that is off is not computed.
  const F = {
    stats: featureOn('dashboard.stats'),
    insights: featureOn('dashboard.insights'),
    trend: featureOn('dashboard.charts.trend'),
    forms: featureOn('dashboard.charts.forms'),
    weekday: featureOn('dashboard.charts.weekday'),
    pages: featureOn('dashboard.charts.pages'),
    inbox: featureOn('dashboard.charts.inbox'),
    content: featureOn('dashboard.charts.content'),
    recent: featureOn('dashboard.recent'),
  };
  const ins = F.insights;

  const days = (RANGES as readonly number[]).includes(asked) ? asked : 30;
  const timeZone = preferencesNow().locale.timeZone || 'UTC';
  const now = Date.now();
  const from = new Date(now - days * DAY);
  const prevFrom = new Date(now - 2 * days * DAY);
  const weekAgo = new Date(now - 7 * DAY);
  const monthsBack = new Date(now - 190 * DAY);
  const staleDraft = new Date(now - 30 * DAY);
  const noText = { $or: [{ seoDescription: '' }, { seoDescription: { $exists: false } }] };

  const [
    published, draft, total, unread, last7Days, recentSubmissions, recentPosts,
    subDaily, subByForm, subByWeekday, subByPage, subByStatus, prevCount, oldestUnread,
    postMonthly, postsNoMeta, postsNoCover, oldestDraft, lastPublished,
    pageGroups, pageMonthly, pagesNoMeta,
    settingsDoc, scheduledPosts, postsInRange, pagesInRange,
  ] = await Promise.all([

    Post.countDocuments({ status: 'published', publishedAt: { $lte: new Date(now) } }),
    Post.countDocuments({ status: 'draft' }),
    Submission.countDocuments({}),
    Submission.countDocuments({ status: 'new' }),
    Submission.countDocuments({ createdAt: { $gte: weekAgo } }),
    canForms && F.recent ? Submission.find({ status: { $ne: 'archived' } }).sort({ createdAt: -1 }).limit(5) : [],
    canBlogs && F.recent ? Post.find().select('-content').sort({ updatedAt: -1 }).limit(5) : [],
    canForms && (F.trend || ins) ? Submission.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: from } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: timeZone } }, n: { $sum: 1 } } }]) : [],
    canForms && (F.forms || ins) ? Submission.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: from } } }, { $group: { _id: '$form', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 12 }]) : [],
    canForms && (F.weekday || ins) ? Submission.aggregate<{ _id: number; n: number }>([{ $match: { createdAt: { $gte: from } } }, { $group: { _id: { $dayOfWeek: { date: '$createdAt', timezone: timeZone } }, n: { $sum: 1 } } }]) : [],
    canForms && (F.pages || ins) ? Submission.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: from }, pageUrl: { $ne: '' } } }, { $group: { _id: '$pageUrl', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 300 }]) : [],
    canForms && F.inbox ? Submission.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]) : [],
    canForms && (F.trend || F.stats || ins) ? Submission.countDocuments({ createdAt: { $gte: prevFrom, $lt: from } }) : 0,
    canForms && ins ? Submission.findOne({ status: 'new' }).sort({ createdAt: 1 }).select('createdAt') : null,
    canBlogs && F.content ? Post.aggregate<{ _id: string; n: number }>([{ $match: { status: 'published', publishedAt: { $gte: monthsBack, $lte: new Date(now) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$publishedAt', timezone: timeZone } }, n: { $sum: 1 } } }]) : [],
    canBlogs && ins ? Post.countDocuments({ status: 'published', publishedAt: { $lte: new Date(now) }, excerpt: '', ...noText }) : 0,
    canBlogs && ins ? Post.countDocuments({ status: 'published', publishedAt: { $lte: new Date(now) }, $or: [{ coverImage: null }, { coverImage: '' }] }) : 0,
    canBlogs && ins ? Post.findOne({ status: 'draft', updatedAt: { $lt: staleDraft } }).sort({ updatedAt: 1 }).select('title updatedAt') : null,
    canBlogs && ins ? Post.findOne({ status: 'published', publishedAt: { $lte: new Date(now) } }).sort({ publishedAt: -1 }).select('publishedAt') : null,
    canPages && (F.stats || F.content || ins) ? Page.aggregate<{ _id: { site: string; status: string }; n: number }>([{ $group: { _id: { site: '$site', status: '$status' }, n: { $sum: 1 } } }]) : [],
    canPages && F.content ? Page.aggregate<{ _id: string; n: number }>([{ $match: { status: 'published', publishedAt: { $gte: monthsBack } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$publishedAt', timezone: timeZone } }, n: { $sum: 1 } } }]) : [],
    canPages && ins ? Page.countDocuments({ status: 'published', ...noText }) : 0,
    (canForms || canSettings) && ins ? getSettingsDoc() : null,
    canBlogs && (F.stats || F.recent || ins) ? Post.countDocuments({ status: 'published', publishedAt: { $gt: new Date(now) } }) : 0,
    canBlogs && F.stats ? Post.countDocuments({ status: 'published', publishedAt: { $gte: from, $lte: new Date(now) } }) : 0,
    canPages && F.stats ? Page.countDocuments({ status: 'published', publishedAt: { $gte: from, $lte: new Date(now) } }) : 0,
  ]);

  // --- Pages -------------------------------------------------------------------------
  const pageCount = (site: string, status: string) => pageGroups.find((g) => g._id.site === site && g._id.status === status)?.n ?? 0;
  const pages = canPages
    ? {
        published: pageCount('main', 'published') + pageCount('shop', 'published'),
        draft: pageCount('main', 'draft') + pageCount('shop', 'draft'),
        bySite: {
          main: { published: pageCount('main', 'published'), draft: pageCount('main', 'draft') },
          shop: { published: pageCount('shop', 'published'), draft: pageCount('shop', 'draft') },
        },
      }
    : null;

  // --- Chart series ------------------------------------------------------------------
  const perDay = new Map(subDaily.map((d) => [d._id, d.n]));
  const submissionsByDay = canForms ? lastDays(days, timeZone).map((date) => ({ date, count: perDay.get(date) ?? 0 })) : null;
  const inRange = submissionsByDay ? submissionsByDay.reduce((s, d) => s + d.count, 0) : 0;
  const byWeekday = canForms ? WEEKDAYS.map((name, i) => ({ name, count: subByWeekday.find((w) => w._id === i + 1)?.n ?? 0 })) : null;

  const pageTotals = new Map<string, number>();
  for (const p of subByPage) pageTotals.set(pathOf(p._id), (pageTotals.get(pathOf(p._id)) ?? 0) + p.n);
  const topPages = canForms ? [...pageTotals].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([path, count]) => ({ path, count })) : null;

  const status = { new: 0, read: 0, archived: 0 };
  for (const s of subByStatus) if (s._id in status) status[s._id as keyof typeof status] = s.n;

  const months = lastMonths(6, timeZone);
  const postMonth = new Map(postMonthly.map((m) => [m._id, m.n]));
  const pageMonth = new Map(pageMonthly.map((m) => [m._id, m.n]));
  const publishedByMonth = canBlogs || canPages
    ? months.map((month) => ({ month, posts: canBlogs ? postMonth.get(month) ?? 0 : 0, pages: canPages ? pageMonth.get(month) ?? 0 : 0 }))
    : null;

  // --- Insights ----------------------------------------------------------------------
  const insights: Insight[] = [];
  const add = (i: Insight) => insights.push(i);
  const blogOn = blogEnabled();

  if (!blogOn && (canBlogs || canSettings)) {
    add({
      id: 'blog-off',
      tone: 'warning',
      title: 'The blog is switched off',
      detail: `Visitors can’t open /blog and the Blog link is hidden in the menus${published ? `, so ${plural(published, 'published post')} ${published === 1 ? 'is' : 'are'} not visible` : ''}.`,
      href: '/settings/blog',
      hrefLabel: 'Blog settings',
    });
  }

  if (canForms) {
    if (settingsDoc) {
      const mail = resolveFormSettings(settingsDoc);
      const smtpOk = Boolean(settingsDoc.smtp?.host && (settingsDoc.smtp?.fromEmail || settingsDoc.smtp?.user));
      if (!mail.enabled) {
        add({ id: 'mail-off', tone: 'warning', title: 'Form emails are off', detail: 'New submissions are saved here but nobody is emailed about them.', href: '/settings/forms', hrefLabel: 'Form submission settings' });
      } else if (!smtpOk) {
        add({ id: 'smtp-missing', tone: 'critical', title: 'Form emails can’t be sent', detail: 'Email (SMTP) isn’t set up, so enquiries are saved here without a notification.', href: '/settings/smtp', hrefLabel: 'Set up SMTP' });
      } else if (!mail.recipients.length && !mail.confirmSubmitter) {
        add({ id: 'mail-nobody', tone: 'warning', title: 'Nobody is emailed about new enquiries', detail: 'Add at least one recipient.', href: '/settings/forms', hrefLabel: 'Add recipients' });
      }
    }

    if (unread > 0) {
      const waitDays = oldestUnread ? Math.floor((now - new Date((oldestUnread as unknown as { createdAt: Date }).createdAt).getTime()) / DAY) : 0;
      add({
        id: 'unread',
        tone: waitDays >= 3 ? 'warning' : 'info',
        title: `${plural(unread, 'enquiry', 'enquiries')} waiting to be read`,
        detail: waitDays >= 1 ? `The oldest has been waiting ${plural(waitDays, 'day')}.` : 'All arrived in the last day.',
        href: '/submissions',
        hrefLabel: 'Open the inbox',
      });
    }

    if (inRange === 0 && prevCount === 0) {
      add({ id: 'trend', tone: total ? 'warning' : 'info', title: `No submissions in ${days} days`, detail: total ? 'Check that the website forms still work: submit a test enquiry.' : 'Nothing has been submitted yet.' });
    } else if (prevCount === 0) {
      add({ id: 'trend', tone: 'good', title: `${plural(inRange, 'submission')} in the last ${days} days`, detail: 'There were none in the 30 days before, so this is new activity.'.replace('30', String(days)) });
    } else {
      const change = Math.round(((inRange - prevCount) / prevCount) * 100);
      add({
        id: 'trend',
        tone: change >= 15 ? 'good' : change <= -15 ? 'warning' : 'info',
        title: change === 0 ? `Submissions are steady at ${inRange}` : `Submissions are ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}%`,
        detail: `${plural(inRange, 'submission')} in the last ${days} days, against ${prevCount} in the ${days} days before.`,
      });
    }

    const topForm = subByForm[0];
    if (topForm && inRange >= 5 && subByForm.length > 1) {
      add({ id: 'top-form', tone: 'info', title: `“${pretty(topForm._id)}” is ${pct(topForm.n, inRange)}% of enquiries`, detail: `${topForm.n} of ${inRange} submissions in the last ${days} days came from this form.` });
    }
    const busiest = byWeekday ? [...byWeekday].sort((a, b) => b.count - a.count)[0] : null;
    if (busiest && inRange >= 7 && busiest.count > 0) {
      add({ id: 'weekday', tone: 'info', title: `Most enquiries arrive on ${busiest.name}s`, detail: `${busiest.count} of ${inRange} (${pct(busiest.count, inRange)}%): a good day to be quick at replying.` });
    }
    if (topPages?.[0] && inRange >= 5) {
      add({ id: 'top-page', tone: 'info', title: `${topPages[0].path} brings the most enquiries`, detail: `${plural(topPages[0].count, 'submission')} came from that page in the last ${days} days.` });
    }
  }

  if (canBlogs) {
    if (postsNoMeta > 0) {
      add({ id: 'posts-meta', tone: 'warning', title: `${plural(postsNoMeta, 'published post')} without a description`, detail: 'No meta description and no excerpt, so search results pick a random snippet.', href: '/posts', hrefLabel: 'Open posts' });
    }
    if (postsNoCover > 0) {
      add({ id: 'posts-cover', tone: 'info', title: `${plural(postsNoCover, 'published post')} without a cover image`, detail: 'Posts with an image get a better preview when shared.', href: '/posts', hrefLabel: 'Open posts' });
    }
    if (oldestDraft) {
      const age = Math.floor((now - new Date((oldestDraft as unknown as { updatedAt: Date }).updatedAt).getTime()) / DAY);
      add({ id: 'stale-draft', tone: 'info', title: `“${oldestDraft.title}” has been a draft for ${plural(age, 'day')}`, detail: `${plural(draft, 'draft post')} in all. Publish or delete the ones that are finished with.`, href: '/posts', hrefLabel: 'Open posts' });
    }
    if (lastPublished?.publishedAt && blogOn) {
      const since = Math.floor((now - new Date(lastPublished.publishedAt).getTime()) / DAY);
      if (since > 45) add({ id: 'cadence', tone: 'info', title: `The last post was published ${plural(since, 'day')} ago`, detail: 'Regular posts help the blog keep its search traffic.' });
    }
  }

  if (canPages && pages) {
    if (pagesNoMeta > 0) {
      add({ id: 'pages-meta', tone: 'warning', title: `${plural(pagesNoMeta, 'published page')} without a meta description`, detail: 'Add one in the page’s SEO settings so search results show a proper summary.', href: '/pages', hrefLabel: 'Open pages' });
    }
    if (pages.draft > 0) {
      add({ id: 'pages-draft', tone: 'info', title: `${plural(pages.draft, 'page')} still ${pages.draft === 1 ? 'a draft' : 'drafts'}`, detail: `${pages.published} published across the main site and the shop.`, href: '/pages', hrefLabel: 'Open pages' });
    }
  }

  if (!insights.some((i) => i.tone === 'critical' || i.tone === 'warning')) {
    add({ id: 'healthy', tone: 'good', title: 'Nothing needs your attention', detail: 'Form emails, content and SEO basics all look fine.' });
  }
  insights.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

  return {
    range: { days, from: from.toISOString(), to: new Date(now).toISOString(), timeZone },
    blogEnabled: blogOn,
    posts: { published, draft, scheduled: scheduledPosts, total: published + draft + scheduledPosts, publishedInRange: postsInRange },
    submissions: { total, unread, last7Days, inRange: canForms ? inRange : 0, previous: canForms ? prevCount : 0 },
    pages: F.stats || F.content ? (pages ? { ...pages, publishedInRange: pagesInRange } : pages) : null,
    charts: {
      submissionsByDay: F.trend ? submissionsByDay : null,
      submissionsByForm: canForms && F.forms ? subByForm.map((f) => ({ form: f._id, count: f.n })) : null,
      submissionsByWeekday: F.weekday ? byWeekday : null,
      topPages: F.pages ? topPages : null,
      submissionStatus: canForms && F.inbox ? status : null,
      publishedByMonth: F.content ? publishedByMonth : null,
    },
    insights: ins ? insights.slice(0, 7) : [],
    features: F,
    recentSubmissions: recentSubmissions.map(serializeSubmission),
    recentPosts: recentPosts.map((p) => serializePost(p, false)),
  };
}

export type DashboardData = Awaited<ReturnType<typeof buildDashboard>>;

dashboardRouter.get('/', ah(async (req, res) => {
  res.json(
    await buildDashboard(Number(req.query.days), {
      blogs: hasPermission(req, 'blogs'),
      forms: hasPermission(req, 'forms'),
      pages: hasPermission(req, 'pages'),
      settings: hasPermission(req, 'settings'),
    }),
  );
}));

// ---------------------------------------------------------------------------
// Activity calendar: what happened on each day of a month
// ---------------------------------------------------------------------------
export interface ActivityEvent {
  id: string;
  /** ISO instant. */
  at: string;
  /** Calendar day in the site's time zone, "2026-12-22". */
  day: string;
  kind: 'submission' | 'post-published' | 'post-scheduled' | 'page-published' | 'edit' | 'media';
  title: string;
  detail: string;
  href?: string;
}

const PER_SOURCE = 300;

dashboardRouter.get('/activity', ah(async (req, res) => {
  if (!featureOn('dashboard.calendar')) return res.status(403).json({ error: 'The activity calendar is switched off in Settings → Advanced.' });
  const canBlogs = hasPermission(req, 'blogs');
  const canForms = hasPermission(req, 'forms');
  const canPages = hasPermission(req, 'pages');
  const timeZone = preferencesNow().locale.timeZone || 'UTC';
  const dayKey = dayKeyIn(timeZone);

  const monthKey = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month)) ? String(req.query.month) : dayKey(new Date()).slice(0, 7);
  const [y, m] = monthKey.split('-').map(Number);
  // A day either side, so a different time zone's edge of the month is still covered; trimmed by day key below.
  const start = new Date(Date.UTC(y, m - 1, 1) - DAY);
  const end = new Date(Date.UTC(y, m, 1) + DAY);
  const range = { $gte: start, $lt: end };
  const now = new Date();

  const [subs, posts, pagesPub, revisions, media] = await Promise.all([
    canForms ? Submission.find({ createdAt: range }).sort({ createdAt: -1 }).limit(PER_SOURCE).select('form fields status createdAt') : [],
    canBlogs ? Post.find({ status: 'published', publishedAt: range }).sort({ publishedAt: -1 }).limit(PER_SOURCE).select('title publishedAt') : [],
    canPages ? Page.find({ status: 'published', publishedAt: range }).sort({ publishedAt: -1 }).limit(PER_SOURCE).select('title site slug publishedAt') : [],
    canBlogs || canPages
      ? Revision.find({ createdAt: range, entity: { $in: [...(canBlogs ? ['post'] : []), ...(canPages ? ['page'] : [])] } }).sort({ createdAt: -1 }).limit(PER_SOURCE).select('entity entityId action title by createdAt')
      : [],
    canBlogs || canPages ? Media.find({ createdAt: range }).sort({ createdAt: -1 }).limit(PER_SOURCE).select('originalName mime createdAt') : [],
  ]);

  const events: ActivityEvent[] = [];
  const push = (e: Omit<ActivityEvent, 'day' | 'at'> & { at: Date }) => {
    const day = dayKey(e.at);
    if (day.startsWith(monthKey)) events.push({ ...e, at: e.at.toISOString(), day });
  };

  for (const s of subs) {
    const f = (s.fields ?? {}) as Record<string, string>;
    const who = Object.entries(f).find(([k, v]) => /name/i.test(k) && v)?.[1] ?? Object.entries(f).find(([k, v]) => /e-?mail/i.test(k) && v)?.[1] ?? '';
    push({ id: `s-${s._id}`, at: (s as unknown as { createdAt: Date }).createdAt, kind: 'submission', title: `${pretty(s.form)} submission`, detail: [who, s.status === 'new' ? 'unread' : ''].filter(Boolean).join(' · '), href: `/submissions?open=${s._id}` });
  }
  for (const p of posts) {
    const at = p.publishedAt as Date;
    push({ id: `p-${p._id}`, at, kind: at > now ? 'post-scheduled' : 'post-published', title: p.title, detail: at > now ? 'Scheduled to go live' : 'Post published', href: `/posts/${p._id}` });
  }
  for (const p of pagesPub) {
    push({ id: `pg-${p._id}`, at: p.publishedAt as Date, kind: 'page-published', title: p.title, detail: `Page published · ${p.site === 'shop' ? 'shop' : 'main site'}`, href: `/pages/${p._id}` });
  }
  for (const r of revisions) {
    const by = r.by?.name || r.by?.email || (r.via === 'mcp' ? 'AI app' : '');
    push({ id: `r-${r._id}`, at: (r as unknown as { createdAt: Date }).createdAt, kind: 'edit', title: r.title || (r.entity === 'post' ? 'Untitled post' : 'Untitled page'), detail: `${pretty(r.action || 'updated')} ${r.entity}${by ? ` · ${by}` : ''}`, href: `/${r.entity === 'post' ? 'posts' : 'pages'}/${r.entityId}` });
  }
  for (const f of media) {
    push({ id: `m-${f._id}`, at: (f as unknown as { createdAt: Date }).createdAt, kind: 'media', title: f.originalName || 'Uploaded file', detail: `Uploaded to the media library · ${f.mime}`, href: '/media' });
  }

  events.sort((a, b) => (a.at < b.at ? 1 : -1));
  res.json({ month: monthKey, timeZone, events, truncated: [subs, posts, pagesPub, revisions, media].some((l) => l.length >= PER_SOURCE) });
}));
