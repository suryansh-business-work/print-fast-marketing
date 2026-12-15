# PrintFast CMS — API contract

Everything lives on the marketing origin, `https://print-fast.com`, served by one
container (`print-fast-cms`, port 9004) that Nginx mounts at four path prefixes:

| Path | What |
| --- | --- |
| `/api/cms/*` | JSON API (this document) |
| `/admin/*` | Admin portal SPA (`cms/admin`, React + MUI) |
| `/blog/*` | Public blog, server-rendered on every request (`cms/blog`, Astro) |
| `/media/*` | Uploaded files, stored on the VPS volume `pf-cms-uploads` |

Local dev ports: server 9004, admin 9005 (Vite, proxies `/api/cms` and `/media`
to 9004), blog 9006 (Astro dev, reads the API at `CMS_API_URL`, default
`http://localhost:9004`).

## Conventions

- JSON in, JSON out. Dates are ISO 8601 strings. Ids are strings (`id`, never `_id`).
- Errors: non-2xx with `{ "error": "Human readable message", "details"?: { [field]: "message" } }`.
  `details` carries per-field validation errors (Yup) so forms can show them inline.
- Auth: httpOnly cookie `pf_cms_session` (JWT, 7 days), set by `/auth/login`.
  Browser requests must send `credentials: 'include'` (same origin, so default `same-origin` is fine).
  `401` = not signed in, `403` = signed in but missing the permission.
- Paginated lists return `{ items: T[], total: number, page: number, limit: number }`
  and accept `?page=1&limit=20` (limit max 100).

## Types

```ts
type Permission = 'blogs' | 'forms' | 'settings' | 'admins';
// "All access" in the UI = every permission. The owner always has all of them.

interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  permissions: Permission[];          // owner: all four
  status: 'active' | 'invited' | 'disabled';
  lastLoginAt: string | null;
  invitedBy: string | null;           // name of the inviter
  createdAt: string;
}

interface Post {
  id: string;
  title: string;
  slug: string;                       // unique, lowercase-kebab
  excerpt: string;
  content: string;                    // sanitized HTML from the rich text editor
  coverImage: string | null;          // URL, usually /media/...
  coverImageAlt: string;
  categories: string[];
  tags: string[];
  authorName: string;
  status: 'draft' | 'published';
  publishedAt: string | null;         // set when first published; editable
  featured: boolean;
  seoTitle: string;
  seoDescription: string;
  readingMinutes: number;             // computed server-side
  createdAt: string;
  updatedAt: string;
}

type PostInput = Omit<Post, 'id' | 'readingMinutes' | 'createdAt' | 'updatedAt'>;
// slug may be '' → generated from the title. publishedAt may be null.

interface Submission {
  id: string;
  form: string;                       // e.g. 'contact', 'home-care', 'territory-plan', 'newsletter'
  fields: Record<string, string>;     // label/name → value, as submitted
  pageUrl: string;
  referrer: string;
  ip: string;
  userAgent: string;
  status: 'new' | 'read' | 'archived';
  createdAt: string;
}

interface MediaFile {
  id: string;
  url: string;                        // /media/<file>
  filename: string;
  originalName: string;
  mime: string;
  size: number;                       // bytes
  createdAt: string;
}

interface Settings {
  general: {
    siteName: string;
    adminEmail: string;               // where "send credentials" and notifications go
    notifyOnSubmission: boolean;
  };
  smtp: {
    host: string;
    port: number;
    secure: boolean;                  // true = implicit TLS (465); false = STARTTLS (587)
    user: string;
    hasPassword: boolean;             // the password itself is never returned
    fromName: string;
    fromEmail: string;
  };
}

interface ServerStats {
  memory: { total: number; free: number; used: number };          // bytes, host
  cpu: { model: string; cores: number; load: [number, number, number] };
  disk: { path: string; total: number; free: number; used: number };
  uploads: { count: number; bytes: number };
  database: { name: string; collections: number; objects: number; dataSize: number; storageSize: number };
  process: { node: string; uptime: number; rss: number; heapUsed: number };   // seconds / bytes
  os: { hostname: string; platform: string; release: string; uptime: number };
}
```

## Auth — `/api/cms/auth`

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/login` | `{ email, password }` | `{ user: AdminUser }` + cookie |
| POST | `/logout` | — | `204` |
| GET | `/me` | — | `{ user: AdminUser }` or `401` |
| POST | `/send-credentials` | — | `{ sentTo: string }` (masked e-mail). Emails the **admin email from Settings** the owner's login e-mail plus a one-time link (1 h) to set a password. Rate limited. |
| POST | `/forgot-password` | `{ email }` | `204` always (no account enumeration). Emails a reset link if the account exists. |
| POST | `/reset-password` | `{ token, password }` | `204` |
| GET | `/invite/:token` | — | `{ email, name }` or `404`/`410` |
| POST | `/accept-invite` | `{ token, name, password }` | `{ user }` + cookie |
| POST | `/change-password` | `{ currentPassword, newPassword }` | `204` |
| PATCH | `/profile` | `{ name }` | `{ user }` |

Passwords: min 8 chars, at least one letter and one number.
Reset / invite links point at `/admin/reset-password?token=…` and `/admin/accept-invite?token=…`.

## Admin users — `/api/cms/admins` (permission `admins`)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ items: AdminUser[] }` |
| POST | `/invite` | `{ email, name?, permissions: Permission[] }` | `{ user: AdminUser }` (status `invited`, invite e-mail sent) |
| PATCH | `/:id` | `{ name?, permissions?, status?: 'active' \| 'disabled' }` | `{ user }` |
| POST | `/:id/resend-invite` | — | `204` |
| DELETE | `/:id` | — | `204` |

The owner cannot be edited, disabled or deleted by others; nobody can delete themselves.

## Posts — `/api/cms/posts` (permission `blogs`)

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET | `/` | `?search&status&category&page&limit` | paginated `Post` (content omitted → `''`) |
| GET | `/meta` | — | `{ categories: string[], tags: string[], authors: string[] }` |
| GET | `/:id` | — | `{ post: Post }` |
| POST | `/` | `PostInput` | `{ post }` (`201`) |
| PUT | `/:id` | `PostInput` | `{ post }` |
| DELETE | `/:id` | — | `204` |
| POST | `/:id/duplicate` | — | `{ post }` (draft copy) |
| GET | `/export` | `?ids=a,b` (blank = all) | `application/zip` download: `posts.json` + `media/*` |
| POST | `/import` | multipart `file` (.zip), field `mode` = `merge` \| `skip` | `{ created, updated, skipped, media }` |

Slug conflicts on create/update → `409 { error, details: { slug } }`.
Import: posts matched by slug. `merge` overwrites existing ones, `skip` leaves them.
Images in the zip are restored into `/media` and every URL in the posts is rewritten.

## Media — `/api/cms/media` (permission `blogs` or `settings`)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/` | multipart `file` (jpg, png, webp, gif, avif; ≤ 10 MB) | `{ file: MediaFile }` |
| GET | `/` | `?page&limit&search` | paginated `MediaFile` |
| DELETE | `/:id` | — | `204` |

## Form submissions — `/api/cms/submissions` (permission `forms`)

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET | `/` | `?form&status&search&from&to&page&limit` | paginated `Submission` |
| GET | `/meta` | — | `{ forms: { key: string, total: number, unread: number }[] }` |
| GET | `/export` | same filters | `text/csv` download |
| GET | `/:id` | — | `{ submission }` |
| PATCH | `/:id` | `{ status }` | `{ submission }` |
| POST | `/bulk` | `{ ids: string[], action: 'read' \| 'archive' \| 'delete' }` | `{ affected }` |
| DELETE | `/:id` | — | `204` |

### Public intake — `POST /api/cms/forms/:form`

No auth. Called by the marketing and shop sites alongside their Zoho submission.
Body: JSON `{ fields: Record<string,string>, pageUrl?: string, referrer?: string }`
(or `application/x-www-form-urlencoded`). Returns `204`. Rate limited, CORS-enabled
for the PrintFast origins, honeypot field `_hp` must be empty.

## Settings — `/api/cms/settings` (permission `settings`)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ settings: Settings }` |
| PUT | `/general` | `Settings['general']` | `{ settings }` |
| PUT | `/smtp` | `Settings['smtp']` minus `hasPassword`, plus `pass?: string` (blank keeps the saved one) | `{ settings }` |
| POST | `/smtp/test` | `{ to: string }` | `{ ok: true, messageId }` or `502 { error }` with the SMTP error |
| GET | `/server` | — | `{ stats: ServerStats }` |

## Dashboard — `GET /api/cms/dashboard` (any signed-in admin)

```ts
{
  posts: { published: number; draft: number; total: number };
  submissions: { total: number; unread: number; last7Days: number };
  recentSubmissions: Submission[];   // 5 newest (empty if no `forms` permission)
  recentPosts: Post[];               // 5 newest, content omitted (empty if no `blogs` permission)
}
```

## Public blog API — `/api/cms/public` (no auth, published posts only)

| Method | Path | Query | Returns |
| --- | --- | --- | --- |
| GET | `/posts` | `?page&limit&category&tag&search` | paginated `Post` (content `''`) |
| GET | `/posts/:slug` | — | `{ post: Post, related: Post[] }` or `404` |
| GET | `/categories` | — | `{ items: { name: string, slug: string, count: number }[] }` |
| GET | `/sitemap` | — | `{ items: { slug: string, updatedAt: string }[] }` |

Category slugs are the kebab-case of the name; `?category=` accepts either.

## Health — `GET /api/cms/health` → `{ ok: true, db: 'up' | 'down' }`
