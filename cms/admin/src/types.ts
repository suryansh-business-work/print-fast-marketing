// Types mirrored from cms/API.md. Keep in sync with the server contract.

export type Permission = 'blogs' | 'pages' | 'forms' | 'settings' | 'admins';
export const ALL_PERMISSIONS: Permission[] = ['blogs', 'pages', 'forms', 'settings', 'admins'];

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  permissions: Permission[];
  status: 'active' | 'invited' | 'disabled';
  lastLoginAt: string | null;
  invitedBy: string | null;
  createdAt: string;
}

export type PostStatus = 'draft' | 'published';

export interface Post extends SeoFields {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImage: string | null;
  coverImageAlt: string;
  categories: string[];
  tags: string[];
  authorName: string;
  /** Up to 5 authors, in display order. */
  authors: PostAuthor[];
  status: PostStatus;
  publishedAt: string | null;
  featured: boolean;
  readingMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export type PostInput = Omit<Post, 'id' | 'readingMinutes' | 'createdAt' | 'updatedAt' | 'authors'> & { authors: string[] };

export interface PostsMeta {
  categories: string[];
  tags: string[];
  authors: string[];
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  media: number;
}

export type SubmissionStatus = 'new' | 'read' | 'archived';

export interface Submission {
  id: string;
  form: string;
  fields: Record<string, string>;
  pageUrl: string;
  referrer: string;
  ip: string;
  userAgent: string;
  status: SubmissionStatus;
  createdAt: string;
}

export interface SubmissionsMeta {
  forms: { key: string; total: number; unread: number }[];
}

export type BulkAction = 'read' | 'archive' | 'delete';

export type MediaKind = 'image' | 'audio' | 'video' | 'document';

export interface MediaFile {
  id: string;
  /** Where the file is kept: this server or ImageKit. */
  provider?: 'vps' | 'imagekit';
  url: string;
  filename: string;
  originalName: string;
  mime: string;
  size: number;
  kind: MediaKind;
  folderId: string | null;
  createdAt: string;
}

/** Virtual folder in the media library (moving never changes a file URL). */
export interface MediaFolder {
  id: string;
  name: string;
  parentId: string | null;
  folderCount: number;
  fileCount: number;
  createdAt: string;
}

export interface MediaListing extends Paginated<MediaFile> {
  folder: MediaFolder | null;
  breadcrumbs: { id: string; name: string }[];
  /** Only on page 1 and without a kind filter. */
  folders: MediaFolder[];
}

export interface MediaStorage {
  disk: { path: string; total: number; free: number; used: number };
  library: { bytes: number; count: number };
  byKind: Record<MediaKind, { bytes: number; count: number }>;
  folders: number;
}

/** 409 body when files are still used by posts or pages. */
export interface MediaUsage {
  type: 'post' | 'page';
  id: string;
  title: string;
}

export interface Settings {
  general: {
    siteName: string;
    adminEmail: string;
  };
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    hasPassword: boolean;
    fromName: string;
    fromEmail: string;
  };
}

/** Settings → Form submissions (server: lib/formSettings.ts). */
export interface FormMailSettings {
  enabled: boolean;
  recipients: string[];
  replyToSubmitter: boolean;
  confirmSubmitter: boolean;
  confirmSubject: string;
  confirmMessage: string;
}

export type SmtpInput = Omit<Settings['smtp'], 'hasPassword'> & { pass?: string };

export interface ServerStats {
  memory: { total: number; free: number; used: number };
  cpu: { model: string; cores: number; load: [number, number, number] };
  disk: { path: string; total: number; free: number; used: number };
  uploads: { count: number; bytes: number };
  database: { name: string; collections: number; objects: number; dataSize: number; storageSize: number };
  process: { node: string; uptime: number; rss: number; heapUsed: number };
  os: { hostname: string; platform: string; release: string; uptime: number };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface DashboardInsight {
  id: string;
  tone: 'critical' | 'warning' | 'info' | 'good';
  title: string;
  detail: string;
  href?: string;
  hrefLabel?: string;
}

export interface DashboardData {
  range: { days: number; from: string; to: string; timeZone: string };
  blogEnabled: boolean;
  posts: { published: number; draft: number; scheduled: number; total: number; publishedInRange: number };
  submissions: { total: number; unread: number; last7Days: number; inRange: number; previous: number };
  pages: { published: number; draft: number; publishedInRange: number; bySite: Record<'main' | 'shop', { published: number; draft: number }> } | null;
  charts: {
    submissionsByDay: Array<{ date: string; count: number }> | null;
    submissionsByForm: Array<{ form: string; count: number }> | null;
    submissionsByWeekday: Array<{ name: string; count: number }> | null;
    topPages: Array<{ path: string; count: number }> | null;
    submissionStatus: { new: number; read: number; archived: number } | null;
    publishedByMonth: Array<{ month: string; posts: number; pages: number }> | null;
  };
  insights: DashboardInsight[];
  features: Record<'stats' | 'insights' | 'trend' | 'forms' | 'weekday' | 'pages' | 'inbox' | 'content' | 'recent', boolean>;
  recentSubmissions: Submission[];
  recentPosts: Post[];
}

export interface ActivityEvent {
  id: string;
  at: string;
  day: string;
  kind: 'submission' | 'post-published' | 'post-scheduled' | 'page-published' | 'edit' | 'media';
  title: string;
  detail: string;
  href?: string;
}

// ---------------------------------------------------------------------------
// Website pages (page builder). Section shapes live in pages/pages/sections.ts.
// ---------------------------------------------------------------------------

export type PageStatus = 'draft' | 'published';

export interface CmsPage extends SeoFields {
  id: string;
  title: string;
  /** main = print-fast.com, shop = shop.print-fast.com */
  site: 'main' | 'shop';
  /** '' = the site's home page. */
  slug: string;
  /** Public path, e.g. "/about-us/". */
  path: string;
  /** Set when imported from a built-in page: the CMS version replaces it once published. */
  source: { path: string; importedAt: string } | null;
  status: PageStatus;
  /** Empty in list responses; use sectionCount there. */
  sections: Record<string, unknown>[];
  sectionCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SitePage {
  site: 'main' | 'shop';
  url: string;
  path: string;
  title: string;
  /** CMS page that already replaces this built-in page (imported), if any. */
  pageId: string | null;
  /** Status of that CMS copy. */
  pageStatus?: PageStatus | null;
}

export type TaxonomyKind = 'category' | 'tag';

export interface TaxonomyTerm {
  id: string;
  kind: TaxonomyKind;
  name: string;
  slug: string;
  description: string;
  postCount: number;
  publishedCount: number;
}

// ---------------------------------------------------------------------------
// Blog authors (a post can list up to 5).
// ---------------------------------------------------------------------------

export interface AuthorSocial {
  linkedin: string;
  twitter: string;
  facebook: string;
  instagram: string;
}

export interface Author {
  id: string;
  name: string;
  slug: string;
  role: string;
  bio: string;
  avatar: string;
  email: string;
  website: string;
  social: AuthorSocial;
  postCount?: number;
  publishedCount?: number;
}

/** The author card embedded in a post. */
export type PostAuthor = Pick<Author, 'id' | 'name' | 'slug' | 'avatar' | 'role'>;

// ---------------------------------------------------------------------------
// AI connections (MCP)
// ---------------------------------------------------------------------------

export interface McpGrant {
  id: string;
  kind: 'oauth' | 'token';
  name: string;
  clientId: string;
  /** Last characters of a personal token. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  /** null = full access; otherwise the access groups it is limited to. */
  access: string[] | null;
}

export interface AccessGroup {
  key: string;
  area: string;
  label: string;
  description: string;
  risky: boolean;
  tools?: string[];
}

export interface AccessPreset {
  key: string;
  label: string;
  description: string;
  groups: string[] | null;
}

export interface ConnectionsData {
  mcpUrl: string;
  permissions: Permission[];
  accessGroups: AccessGroup[];
  accessPresets: AccessPreset[];
  items: McpGrant[];
}

export interface ConnectRequest {
  id: string;
  clientName: string;
  clientUri: string;
  logoUri: string;
  redirectHost: string;
  scopes: string[];
  permissions: Permission[];
  canApprove: boolean;
  accessGroups: AccessGroup[];
  accessPresets: AccessPreset[];
}

// ---------------------------------------------------------------------------
// SEO (per URL) and site-wide SEO / tracking settings
// ---------------------------------------------------------------------------

/** Shared by pages, posts and URL overrides (server lib/seoSchema.ts). */
export interface SeoFields {
  seoTitle: string;
  seoDescription: string;
  /** Comma separated. */
  seoKeywords: string;
  /** https URL or a path like /about-us/; '' = the page's own URL. */
  canonical: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  noindex: boolean;
  nofollow: boolean;
  /** JSON-LD: '' or a JSON object/array. */
  schemaJson: string;
}

export type SiteKey = 'main' | 'shop';

export interface SeoOverride extends SeoFields {
  id: string;
  site: SiteKey;
  /** Normalised: /, /about-us/, /blog/category/x/. */
  path: string;
  updatedAt: string;
}

/** What the live page currently publishes. */
export interface SeoLive {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  robots: string;
  keywords: string;
}

export interface SeoInspect {
  live: SeoLive | null;
  override: SeoOverride | null;
}

export const ORG_TYPES = ['Organization', 'LocalBusiness', 'ProfessionalService', 'Store'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

export interface SeoSettings {
  enabled: boolean;
  siteName: string;
  titleTemplate: string;
  defaultDescription: string;
  defaultOgImage: string;
  twitterHandle: string;
  locale: string;
  organization: {
    type: OrgType;
    name: string;
    legalName: string;
    url: string;
    logo: string;
    description: string;
    phone: string;
    email: string;
    foundingDate: string;
    priceRange: string;
    sameAs: string[];
    areaServed: string[];
    openingHours: string[];
    address: { street: string; city: string; region: string; postalCode: string; country: string };
    geo: { lat: number | null; lng: number | null };
  };
  geoMeta: { enabled: boolean; region: string; placename: string };
  verification: { google: string; bing: string; yandex: string; pinterest: string; facebook: string };
  robots: { allowAiCrawlers: boolean; disallow: string[]; extra: string };
  llms: { enabled: boolean; summary: string; extra: string };
}

export type SnippetCategory = 'necessary' | 'analytics' | 'marketing';

export interface TrackingSnippet {
  id: string;
  name: string;
  category: SnippetCategory;
  placement: 'head' | 'bodyEnd';
  html: string;
  enabled: boolean;
}

export interface TrackingSettings {
  ga4Id: string;
  gtmId: string;
  googleAdsId: string;
  metaPixelId: string;
  openaiPixelId: string;
  linkedinPartnerId: string;
  snippets: TrackingSnippet[];
}
