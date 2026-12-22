import type { Permission } from '../../types';

// Light-weight description of every Settings tab and the sections inside them: used by the Settings
// tabs themselves, the search box on the Settings page and the global search (⌘K / Ctrl+K).
// Keep `key` in step with TABS in SettingsPage.tsx.
export interface TabMeta {
  key: string;
  label: string;
  title?: string;
  subtitle?: string;
  perm?: Permission;
  /** Hidden when this feature switch (Settings → Advanced) is off. */
  feature?: string;
  /** Only listed when the URL carries ?af=1. */
  hidden?: boolean;
  /** Extra words people may search for. */
  keywords?: string;
}

export const TAB_META: TabMeta[] = [
  { key: 'general', label: 'General', perm: 'settings', keywords: 'site name admin email company' },
  {
    key: 'preferences',
    label: 'Site preferences',
    title: 'Site preferences',
    subtitle: 'Language, time zone, media uploads, maintenance mode and security.',
    perm: 'settings',
    keywords: 'language locale timezone time zone date format uploads maintenance security password login',
  },
  {
    key: 'blog',
    label: 'Blog',
    title: 'Blog',
    subtitle: 'Switch the blog on or off for visitors, and set how it lists posts and its RSS feed.',
    perm: 'settings',
    feature: 'blog.settings',
    keywords: 'blog on off switch rss feed posts per page related reading time',
  },
  { key: 'smtp', label: 'Email (SMTP)', perm: 'settings', keywords: 'smtp mail email server host port password sender from test' },
  {
    key: 'forms',
    label: 'Form submissions',
    title: 'Form submissions',
    subtitle: 'Who is emailed when someone fills in a form on the website, and whether the visitor gets a confirmation.',
    perm: 'settings',
    feature: 'forms.notifications',
    keywords: 'forms notification email recipients reply visitor confirmation enquiries',
  },
  {
    key: 'reports',
    label: 'Reports (email & Slack)',
    title: 'Dashboard reports',
    subtitle: 'Send the dashboard summary by email and to Slack, daily or weekly.',
    perm: 'settings',
    feature: 'digest',
    keywords: 'digest report schedule daily weekly email slack channel dashboard summary',
  },
  { key: 'seo', label: 'SEO & GEO', title: 'SEO & GEO', subtitle: 'How print-fast.com, the shop and the blog appear in Google, social shares and AI search.', perm: 'settings', feature: 'seo', keywords: 'seo meta title description schema open graph geo ai search organization' },
  {
    key: 'files',
    label: 'robots.txt & sitemap',
    title: 'robots.txt & sitemap',
    subtitle: 'What search engines may crawl, and where your sitemap lives.',
    perm: 'settings',
    feature: 'seo',
    keywords: 'robots sitemap llms crawl index',
  },
  { key: 'redirects', label: 'Redirects', title: 'Redirects', subtitle: 'Send old or short addresses to the right page (301 / 302).', perm: 'settings', feature: 'redirects', keywords: '301 302 redirect old url csv' },
  { key: 'tracking', label: 'Tracking & pixels', title: 'Tracking & pixels', subtitle: "Analytics, ad pixels and other tags, loaded only with the visitor's cookie consent.", perm: 'settings', feature: 'tracking', keywords: 'analytics google tag manager pixel facebook meta cookie consent' },
  {
    key: 'storage',
    label: 'Media storage',
    title: 'Media storage',
    subtitle: 'Where uploaded files are kept: this server (VPS) or ImageKit, and which one AI apps upload to.',
    perm: 'settings',
    feature: 'media.storage',
    keywords: 'uploads imagekit vps cdn images storage mcp ai upload',
  },
  {
    key: 'ssl',
    label: 'SSL certificates',
    title: 'SSL certificates',
    subtitle: 'When each HTTPS certificate expires, renew one now, and the schedule that renews them automatically.',
    perm: 'settings',
    feature: 'domains.ssl',
    keywords: 'ssl https certificate expiry renew lets encrypt',
  },
  { key: 'domains', label: 'Domains & DNS', title: 'Domains & DNS', subtitle: 'The domains the websites answer on, their A records and DNS checks.', perm: 'settings', feature: 'domains', keywords: 'domain dns a record host' },
  { key: 'openai', label: 'OpenAI', title: 'OpenAI', subtitle: 'Your OpenAI key, for writing blog posts and editing pages from a prompt.', perm: 'settings', feature: 'openai', keywords: 'openai gpt api key ai write' },
  { key: 'admins', label: 'Admins', perm: 'admins', keywords: 'users team invite roles permissions owner' },
  { key: 'server', label: 'Server', perm: 'settings', feature: 'server', keywords: 'server memory disk cpu terminal command shell stats' },
  { key: 'ai', label: 'AI connections', title: 'AI connections', subtitle: 'Connect AI assistants such as Claude or ChatGPT to the CMS, and manage what is connected.', feature: 'mcp', keywords: 'mcp claude chatgpt token connect ai' },
  { key: 'profile', label: 'Profile', title: 'Your profile', keywords: 'my name password change account' },
  {
    key: 'advanced',
    label: 'Advanced',
    title: 'Advanced features',
    subtitle: 'Switch whole features of the CMS on or off. Protected by the advanced password.',
    perm: 'settings',
    hidden: true,
    keywords: 'feature flags switches',
  },
];

export interface SettingsEntry {
  tab: string;
  /** Element id of a section inside the tab; omitted = the tab itself. */
  section?: string;
  title: string;
  keywords?: string;
}

/** Sections worth jumping straight to. Tabs themselves are searched from TAB_META. */
export const SETTINGS_SECTIONS: SettingsEntry[] = [
  { tab: 'blog', section: 'blog-switch', title: 'Show the blog on the website', keywords: 'blog on off hide navigation menu 404' },
  { tab: 'blog', section: 'blog-reading', title: 'Blog reading', keywords: 'posts per page related posts reading time' },
  { tab: 'blog', section: 'blog-feed', title: 'RSS feed', keywords: 'rss atom feed items' },
  { tab: 'forms', section: 'forms-notify', title: 'Email notifications for form submissions', keywords: 'recipients reply to send test' },
  { tab: 'forms', section: 'forms-confirm', title: 'Confirmation email to the visitor', keywords: 'thank you subject message' },
  { tab: 'preferences', section: 'pref-locale', title: 'Language & time zone', keywords: 'timezone date format locale language' },
  { tab: 'preferences', section: 'pref-media', title: 'Media upload limits', keywords: 'file size allowed types' },
  { tab: 'preferences', section: 'pref-maintenance', title: 'Maintenance mode', keywords: 'back soon 503 offline' },
  { tab: 'preferences', section: 'pref-security', title: 'Admin security', keywords: 'login attempts ip allow list session' },
  { tab: 'preferences', section: 'pref-danger', title: 'Export a full backup', keywords: 'backup export download zip' },
  { tab: 'redirects', section: 'redirect-test', title: 'Test a redirect', keywords: 'trace hops' },
  { tab: 'redirects', section: 'redirect-csv', title: 'Import & export redirects (CSV)', keywords: 'csv bulk' },
  { tab: 'seo', section: 'seo-general', title: 'SEO defaults', keywords: 'title template description' },
  { tab: 'tracking', section: 'tracking-ids', title: 'Analytics tags & pixels', keywords: 'ga4 gtm pixel' },
  { tab: 'ssl', section: 'certificates', title: 'SSL certificate list and renewal schedule', keywords: 'renew now check expiry' },
  { tab: 'domains', section: 'certificates', title: 'SSL certificates (on Domains & DNS)', keywords: 'renew expiry' },
];
