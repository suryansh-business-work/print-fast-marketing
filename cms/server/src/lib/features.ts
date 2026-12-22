import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { HttpError } from './http.js';

// ---------------------------------------------------------------------------
// Feature switches (Settings → Advanced). A tree: turning a parent off turns
// off everything under it. Stored as { key: boolean } on the settings
// document; a key that is not stored is on (except defaultOff ones). The admin
// reads this tree from GET /features/advanced.
//
// Changing switches needs the Advanced password (default Admin@12345), which
// unlocks the section for UNLOCK_MINUTES with a signed, short-lived token.
// ---------------------------------------------------------------------------

export interface FeatureDef {
  key: string;
  label: string;
  description?: string;
  /** Off until someone with the advanced password switches it on (for features that can do real damage). */
  defaultOff?: boolean;
  children?: FeatureDef[];
}

export const FEATURES: FeatureDef[] = [
  {
    key: 'blog',
    label: 'Blog',
    description: 'Everything about blog posts.',
    children: [
      { key: 'blog.posts', label: 'Posts', children: [
        { key: 'blog.posts.create', label: 'Create new posts' },
        { key: 'blog.posts.delete', label: 'Delete posts' },
        { key: 'blog.posts.import', label: 'Import / export posts' },
        { key: 'blog.posts.revisions', label: 'Post revisions & history' },
      ] },
      { key: 'blog.taxonomies', label: 'Categories & tags' },
      { key: 'blog.authors', label: 'Authors' },
      { key: 'blog.ai', label: 'Write with AI (OpenAI)' },
      {
        key: 'blog.schedule',
        label: 'Schedule posts for later',
        description: 'A post with a future publish date goes live by itself at that time.',
        children: [
          { key: 'blog.schedule.picker', label: 'Schedule button and publish date & time' },
          { key: 'blog.schedule.status', label: '“Scheduled” status and filter in the posts list' },
        ],
      },
      {
        key: 'blog.settings',
        label: 'Blog settings tab',
        description: 'Settings → Blog.',
        children: [
          { key: 'blog.settings.switch', label: 'Blog on/off switch (hides /blog and its menu links)' },
          { key: 'blog.settings.reading', label: 'Reading options (posts per page, related posts, reading time)' },
          { key: 'blog.settings.rss', label: 'RSS feed options' },
        ],
      },
    ],
  },
  {
    key: 'pages',
    label: 'Pages',
    description: 'Website pages built or edited in the CMS.',
    children: [
      { key: 'pages.create', label: 'Create new pages' },
      { key: 'pages.delete', label: 'Delete pages' },
      { key: 'pages.builtIn', label: 'Edit built-in website pages (import)' },
      { key: 'pages.legacyEditor', label: 'Legacy editor (section forms)' },
      { key: 'pages.liveEditor', label: 'Live editor (visual, GrapesJS)' },
      { key: 'pages.revisions', label: 'Page revisions & history' },
      { key: 'pages.importExport', label: 'Import / export pages as JSON' },
      { key: 'pages.ai', label: 'Edit pages with AI (OpenAI)' },
    ],
  },
  { key: 'navigation', label: 'Navigation menus', description: 'Header and footer menus of the websites.' },
  {
    key: 'forms',
    label: 'Form submissions',
    children: [
      {
        key: 'forms.notifications',
        label: 'Form emails (Settings → Form submissions)',
        description: 'Off: no email is sent for new submissions at all. They are still saved.',
        children: [
          { key: 'forms.notifications.recipients', label: 'Team notification to a list of recipients' },
          { key: 'forms.notifications.replyTo', label: 'Replies go to the visitor' },
          { key: 'forms.notifications.visitorConfirm', label: 'Confirmation email to the visitor' },
          { key: 'forms.notifications.test', label: 'Send a test notification' },
        ],
      },
    ],
  },
  {
    key: 'dashboard',
    label: 'Dashboard',
    description: 'The home screen of the admin.',
    children: [
      { key: 'dashboard.stats', label: 'Count tiles (pages, posts, submissions)' },
      { key: 'dashboard.insights', label: 'Insights (short written findings)' },
      {
        key: 'dashboard.charts',
        label: 'Charts',
        children: [
          { key: 'dashboard.charts.trend', label: 'Submissions over time' },
          { key: 'dashboard.charts.forms', label: 'Submissions by form' },
          { key: 'dashboard.charts.weekday', label: 'Busiest days of the week' },
          { key: 'dashboard.charts.pages', label: 'Pages that bring enquiries' },
          { key: 'dashboard.charts.inbox', label: 'Inbox status' },
          { key: 'dashboard.charts.content', label: 'Content published per month and content status' },
        ],
      },
      { key: 'dashboard.calendar', label: 'Activity calendar' },
      { key: 'dashboard.recent', label: 'Recent submissions and recent posts' },
    ],
  },
  {
    key: 'header',
    label: 'Top bar',
    children: [
      {
        key: 'header.clock',
        label: 'Live date and time in the top bar',
        children: [{ key: 'header.clock.calendar', label: 'Calendar pop-up' }],
      },
    ],
  },
  {
    key: 'preferences',
    label: 'Site preferences options',
    description: 'Individual options inside Settings → Site preferences.',
    children: [{ key: 'preferences.timezone', label: 'Time zone picker (and the time zone used for dates)' }],
  },
  {
    key: 'search',
    label: 'Search',
    description: 'The search box in the top bar (Ctrl+K) and the search in Settings.',
    children: [
      { key: 'search.posts', label: 'Find blog posts' },
      { key: 'search.pages', label: 'Find pages' },
      { key: 'search.submissions', label: 'Find form submissions' },
      { key: 'search.media', label: 'Find media files' },
      { key: 'search.settings', label: 'Find settings and menu items' },
    ],
  },
  {
    key: 'digest',
    label: 'Reports by email and Slack',
    description: 'Settings → Reports: the dashboard summary sent daily or weekly.',
    children: [
      { key: 'digest.email', label: 'Send by email' },
      { key: 'digest.slack', label: 'Send to Slack (channel picker or webhook)' },
      { key: 'digest.schedule', label: 'Automatic daily / weekly schedule', description: 'Off: reports go out only when someone clicks “Send now”.' },
      { key: 'digest.preview', label: 'Preview of the report' },
      { key: 'digest.sendNow', label: '“Send now” and “Send me a test”' },
    ],
  },
  { key: 'social', label: 'Social (coming soon)', description: 'The Social entry in the sidebar and its preview page.' },
  {
    key: 'media',
    label: 'Media library',
    children: [
      {
        key: 'media.storage',
        label: 'Media storage tab (Settings → Media storage)',
        description: 'Choose where uploads are kept. Off: files always go to this server.',
        children: [
          { key: 'media.storage.imagekit', label: 'ImageKit as a storage option' },
          { key: 'media.storage.mcp', label: 'Separate storage choice for AI apps (MCP uploads)' },
        ],
      },
    ],
  },
  {
    key: 'seo',
    label: 'SEO & GEO',
    children: [
      { key: 'seo.overrides', label: 'SEO of any page address' },
      { key: 'seo.robots', label: 'robots.txt editor' },
      { key: 'seo.sitemap', label: 'Sitemap settings' },
    ],
  },
  { key: 'tracking', label: 'Tracking & pixels' },
  {
    key: 'domains',
    label: 'Domains & DNS',
    description: 'Domains, A records and DNS checks.',
    children: [
      {
        key: 'domains.ssl',
        label: 'SSL certificates tab',
        children: [
          { key: 'domains.ssl.expiry', label: 'Expiry overview' },
          { key: 'domains.ssl.renew', label: '“Renew now” buttons' },
          { key: 'domains.ssl.schedule', label: 'Renewal schedule and “Check now”' },
        ],
      },
    ],
  },
  { key: 'redirects', label: 'Redirects' },
  { key: 'openai', label: 'OpenAI', description: 'The OpenAI key and every AI writing button.' },
  { key: 'mcp', label: 'AI connections (MCP)', description: 'Claude, ChatGPT and other apps connected over MCP.' },
  {
    key: 'server',
    label: 'Server stats',
    children: [
      {
        key: 'server.terminal',
        label: 'Terminal',
        description: 'A command line inside the CMS container, in the Server tab. Off until you switch it on here. Owners only, and each session needs the advanced password.',
        defaultOff: true,
        children: [{ key: 'server.terminal.suggestions', label: 'Suggested commands' }],
      },
    ],
  },
];

const flatten = (defs: FeatureDef[], out: string[] = []) => {
  for (const d of defs) {
    out.push(d.key);
    if (d.children) flatten(d.children, out);
  }
  return out;
};
export const FEATURE_KEYS = flatten(FEATURES);
const flattenDefs = (defs: FeatureDef[], out: FeatureDef[] = []) => {
  for (const d of defs) {
    out.push(d);
    if (d.children) flattenDefs(d.children, out);
  }
  return out;
};
/** Keys that are off until they are stored as true. */
export const DEFAULT_OFF = new Set(flattenDefs(FEATURES).filter((d) => d.defaultOff).map((d) => d.key));

export type FeatureFlags = Record<string, boolean>;

/** Stored switches → the effective state of every key (a parent off turns its children off). */
export function resolveFeatures(stored: unknown): FeatureFlags {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const out: FeatureFlags = {};
  for (const key of FEATURE_KEYS) {
    const parts = key.split('.');
    let on = true;
    for (let i = 1; i <= parts.length && on; i++) {
      const prefix = parts.slice(0, i).join('.');
      if (raw[prefix] === false || (DEFAULT_OFF.has(prefix) && raw[prefix] !== true)) on = false;
    }
    out[key] = on;
  }
  return out;
}

/** Only known keys, as booleans. */
export const cleanFeatureInput = (input: unknown): FeatureFlags => {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return Object.fromEntries(FEATURE_KEYS.filter((k) => typeof raw[k] === 'boolean').map((k) => [k, raw[k] as boolean]));
};

// --- current state, cached in memory and refreshed on save -------------------------
let current: FeatureFlags = resolveFeatures({});
export const featuresNow = () => current;
export const featureOn = (key: string) => current[key] !== false;
export const setFeaturesCache = (stored: unknown) => {
  current = resolveFeatures(stored);
};

/** API guard: 403 when the feature (or a parent) is switched off in Settings → Advanced. */
export const requireFeature =
  (...keys: string[]) =>
  (_req: Request, _res: Response, next: NextFunction) => {
    const off = keys.find((k) => !featureOn(k));
    if (off) return next(new HttpError(403, `This feature is switched off in Settings → Advanced (${off}).`, { feature: off }));
    next();
  };

// --- Advanced password and unlock token --------------------------------------------
export const DEFAULT_ADVANCED_PASSWORD = 'Admin@12345';
export const UNLOCK_MINUTES = 30;
export const ADVANCED_HEADER = 'x-pf-advanced';

export const hashAdvancedPassword = (pw: string) => bcrypt.hash(pw, 12);

export async function checkAdvancedPassword(pw: string, hash: string | null | undefined) {
  if (!hash) return pw === DEFAULT_ADVANCED_PASSWORD;
  return bcrypt.compare(pw, hash);
}

const sign = (payload: string) => crypto.createHmac('sha256', `${config.jwtSecret}:pf-advanced`).update(payload).digest('base64url');

/** A token bound to the admin, valid for UNLOCK_MINUTES. */
export function issueUnlockToken(userId: string) {
  const exp = Date.now() + UNLOCK_MINUTES * 60_000;
  const payload = `${userId}.${exp}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(exp).toISOString() };
}

export function verifyUnlockToken(token: string | undefined, userId: string) {
  if (!token) return false;
  const [uid, exp, sig] = token.split('.');
  if (!uid || !exp || !sig || uid !== userId || Number(exp) < Date.now()) return false;
  const expected = sign(`${uid}.${exp}`);
  return expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

/** Guard for changing advanced settings: needs a valid unlock token in X-PF-Advanced. */
export const requireUnlocked = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.admin || !verifyUnlockToken(req.get(ADVANCED_HEADER), String(req.admin._id))) {
    return next(new HttpError(423, 'Advanced settings are locked. Enter the advanced password first.'));
  }
  next();
};
