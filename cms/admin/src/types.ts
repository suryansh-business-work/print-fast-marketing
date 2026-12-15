// Types mirrored from cms/API.md. Keep in sync with the server contract.

export type Permission = 'blogs' | 'forms' | 'settings' | 'admins';
export const ALL_PERMISSIONS: Permission[] = ['blogs', 'forms', 'settings', 'admins'];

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

export interface Post {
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
  status: PostStatus;
  publishedAt: string | null;
  featured: boolean;
  seoTitle: string;
  seoDescription: string;
  readingMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export type PostInput = Omit<Post, 'id' | 'readingMinutes' | 'createdAt' | 'updatedAt'>;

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

export interface MediaFile {
  id: string;
  url: string;
  filename: string;
  originalName: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface Settings {
  general: {
    siteName: string;
    adminEmail: string;
    notifyOnSubmission: boolean;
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

export interface DashboardData {
  posts: { published: number; draft: number; total: number };
  submissions: { total: number; unread: number; last7Days: number };
  recentSubmissions: Submission[];
  recentPosts: Post[];
}
