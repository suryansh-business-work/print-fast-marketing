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
    adminEmail: string;               // where "send credentials" and password links go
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

// Settings → Form submissions (GET/PUT /settings/forms)
interface FormMailSettings {
  enabled: boolean;                   // master switch: false = no form e-mail at all (submissions are still saved)
  recipients: string[];               // team addresses that get every submission; max 10, lower-cased, de-duplicated
  replyToSubmitter: boolean;          // Reply-To of the team e-mail = the visitor's address
  confirmSubmitter: boolean;          // also send a thank-you to the visitor's address
  confirmSubject: string;             // required when confirmSubmitter, max 150
  confirmMessage: string;             // required when confirmSubmitter, max 1000; the visitor's answers are never echoed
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
`PostInput.authors`: up to 5 author ids, names, or `{ id | slug | name }`; unknown names are created.
`Post.authors` comes back as author cards `{ id, name, slug, role, avatar, bio, website, social }`.
Other fields: `featured: boolean`, `categories`/`tags` (names, managed under `/taxonomies`).
Import: posts matched by slug. `merge` overwrites existing ones, `skip` leaves them.
Images in the zip are restored into `/media` and every URL in the posts is rewritten.

## Media — `/api/cms/media` (permission `blogs`, `pages` or `settings`)

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET | `/` | `?folder&search&kind&sort&page&limit` (`search` looks in every folder) | `{ folder, breadcrumbs, folders, items, total, page, limit }` |
| GET | `/folders` | — | every folder (for move/copy pickers) |
| GET | `/storage` | — | `{ disk, library, byKind, folders }` |
| POST | `/` | multipart files (≤ 20), `?folder`, `?accept=image`, `?storage=vps\|imagekit` (default: Settings → Media storage; AI apps may have their own default) | `{ file, files, failed }` (`201`). `file.provider` is `vps` or `imagekit`; for ImageKit `file.url` is the CDN link |
| POST | `/folders` | `{ name, parentId }` | folder (`201`) |
| PATCH | `/folders/:id` | `{ name?, parentId? }` | folder (no moving into itself) |
| PATCH | `/:id` | `{ name?, folderId? }` | rename / move a file |
| POST | `/bulk` | `{ action: 'move' \| 'copy' \| 'delete', ids, folderIds, target?, force? }` | result, or `409 { usedBy, fileCount }` when files are in use |
| DELETE | `/:id` | `?force=1` | `204`, or `409 { usedBy }` |

Kinds and limits: images (jpg, png, webp, gif, avif) 10 MB, audio 100 MB, video 500 MB, PDF 50 MB. Types are sniffed from the bytes.

### Media storage — `/api/cms/settings/storage` (permission `settings`, switch `media.storage`)

Where uploads are kept: this server (VPS, `/media/<file>`) or ImageKit (CDN). Files already uploaded stay where they are; deleting an ImageKit file also deletes it there unless `deleteRemote` is false; copying one downloads and re-uploads it.

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ storage: { provider, mcpProvider: 'same'\|'vps'\|'imagekit', imagekit: { hasKey, urlEndpoint, folder, deleteRemote } }, counts: { vps, imagekit } }` (the key is never returned) |
| PUT | `/` | `{ provider, mcpProvider, imagekit: { privateKey?, urlEndpoint, folder, deleteRemote } }` (blank `privateKey` keeps the saved one; stored AES-256-GCM encrypted) | same as GET's `storage` |
| POST | `/imagekit/test` | `{ privateKey? }` (blank = saved key) | `{ ok: true }` or `400` when ImageKit rejects the key |

## Website pages — `/api/cms/pages` (permission `pages`)

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET | `/` | `?site&search&status&page&limit` | paginated `Page` (sections omitted) |
| GET | `/site-pages` | `?site` | every page in the live sitemap, with `pageId`/`pageStatus` of its CMS copy |
| POST | `/import` | `{ site, path }` | `{ page }` (`201`), `{ page, existing: true }`, `404` not on the site, `502` fetch failed |
| GET | `/:id` | — | `{ page }` |
| POST | `/` | `PageInput` | `{ page }` (`201`); `409` when a built-in page uses the address |
| PUT | `/:id` | `PageInput` | `{ page }` (imported pages keep their site and slug) |
| POST | `/:id/duplicate` | — | draft copy (locked sections dropped) |
| DELETE | `/:id` | — | `{ ok }` (an imported page's original comes back) |

`PageInput = { title, slug ('' = home), site: 'main' | 'shop', status, seoTitle, seoDescription, ogImage, noindex, sections[] }`.
Section types and fields: `server/src/lib/pageSchema.ts` (also returned by the MCP tool `section_reference`).
`html` sections come from imports; `locked` ones (forms, widgets, scripts) are always served from the live original and can't be changed.

How pages are served: Nginx sends page URLs on print-fast.com and shop.print-fast.com to the CMS first.
The CMS answers published pages and gives a fast `404` for everything else, so Nginx falls back to the static site.
Pages render inside the live site's header and footer. Drafts can be previewed at `/admin/preview/:id`.

## SEO & GEO

Pages, posts and URL overrides share `SeoFields = { seoTitle, seoDescription, seoKeywords, canonical, ogTitle, ogDescription, ogImage, noindex, nofollow, schemaJson }` (`server/src/lib/seoSchema.ts`). Empty values keep what the page was built with.

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET / PUT | `/settings/seo` (permission `settings`) | `SeoSettings` | `{ seo }`: site name, title template, defaults, organization and local details, geo meta, verification, robots, llms.txt |
| GET / PUT | `/settings/tracking` (permission `settings`) | `{ ga4Id, gtmId, googleAdsId, metaPixelId, openaiPixelId, linkedinPartnerId, snippets[] }` | `{ tracking }` |
| GET | `/seo/overrides` (permission `pages` or `settings`) | `?site&search` | `{ items }` |
| POST / PUT / DELETE | `/seo/overrides[/:id]` | `{ site, path, ...SeoFields }` | `{ item }`; `409` if the address already has one |
| GET | `/seo/inspect` | `?site&path` | `{ live: { title, description, keywords, canonical, ogImage, robots }, override }` |

How it's applied (`server/src/lib/seo.ts`). Every HTML page is processed on the server, so crawlers and AI assistants see the final tags without running JavaScript. That covers built-in pages listed in each site's sitemap, CMS pages and the blog.
- **What the pass does:** applies the URL override or page fields and the title template, fills default description and share image, and adds `og:site_name`, `twitter:site`, verification and geo meta.
- **Structured data:** replaces the Organization JSON-LD with the settings version. It also adds a WebSite SearchAction, WebPage, BreadcrumbList, FAQPage (from FAQ sections) and custom JSON-LD.
- **Tracking:** writes the standard tags into the `<head>` of every page (landing pages under `/lp/` included), so they are in the HTML without running JavaScript. Google (GA4, Ads, Tag Manager) are the real `gtag.js` / GTM tags with Consent Mode v2 set to denied until the visitor accepts that category in the cookie banner (`pf-cookie-consent-v1`, `pf-cookie-change`). Meta, OpenAI and LinkedIn are their standard snippets, inert (`type="text/plain"`) until Marketing is accepted. Custom snippets are released by their category. `/api/cms/public/tracking.js` builds the same tags in the browser for pages that do not pass through the CMS.
- **Files:** `/robots.txt` (AI crawler rules), `/llms.txt` (site summary, contact, pages, latest posts) and `/pages-sitemap.xml` (CMS-built pages) are generated per host.
- **Timing:** changes apply within ~30 s, with no rebuild or deploy. `enabled: false` turns it all off, so pages and files are served exactly as built.

## Categories & tags — `/api/cms/taxonomies/:kind` (`kind` = `category` | `tag`, permission `blogs`)

`GET /` → `{ items: { id, name, slug, description, count }[] }` · `POST /` `{ name, slug?, description? }` · `PUT /:id` (renames on every post, returns `updatedPosts`) · `DELETE /:id` (removes from posts).

## Authors — `/api/cms/authors` (permission `blogs`)

`GET /` → `{ items: Author[] }` with post counts · `GET /:id` · `POST /` / `PUT /:id` `{ name, slug?, role, bio, avatar, email, website, social: { linkedin, twitter, facebook, instagram } }` · `DELETE /:id` → `{ ok, updatedPosts }`.
`email` is never public.

## AI connections — `/api/cms/connections` (any signed-in admin, browser session only)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ mcpUrl, permissions, accessGroups[], accessPresets[], items: Grant[] }` (your connected apps and tokens; `Grant.access` is `null` for full access, else the access groups it is limited to) |
| GET | `/requests/:id` | — | consent-screen details of a pending OAuth request |
| POST | `/requests/:id/approve` | `{ access?: string[] \| null }` (null / omitted = full access) | `{ redirect }` (send the browser there) |
| POST | `/requests/:id/deny` | — | `{ redirect }` |
| POST | `/tokens` | `{ name, days: 7 \| 30 \| 90 \| 365 \| null, access?: string[] \| null }` | `{ token, item }`; the token is shown once |
| PATCH | `/:id` | `{ access: string[] \| null }` | `{ item }`; takes effect on the next request |
| DELETE | `/:id` | — | revoke an app or token |

Requests carrying a bearer token get `403`, so a token can't approve apps or mint more tokens.

## MCP server — `POST /api/cms/mcp`

Streamable HTTP, stateless, JSON responses. Auth: `Authorization: Bearer <token>`. The token is an OAuth access token (`pfa_…`, 1 h, refreshable) or a personal token (`pfp_…`).
OAuth 2.1 + PKCE with dynamic client registration, served at the site root:
`/.well-known/oauth-protected-resource/api/cms/mcp`, `/.well-known/oauth-authorization-server`, `/authorize`, `/token`, `/register`, `/revoke`.
`/authorize` sends the admin to the consent screen at `/admin/connect/:id`.

Tools act as the approving admin with exactly their permissions; each one calls this REST API over loopback:
pages (list, list/import website pages, get, create, update, add/update/hide/move/remove section, publish, duplicate, delete), posts (list, get, meta, create, update, publish, delete), categories/tags, authors, media (list, upload from URL, storage), form submissions (read), `whoami`, `section_reference`.
Revoking the connection in Settings → AI connections stops it at once.

**Micro-level access.** A connection (app or token) is full access, or limited to *access groups* (`GET /connections` → `accessGroups`): e.g. `pages.read`, `pages.write`, `pages.publish`, `pages.delete`, `posts.write`, `taxonomy.write`, `authors.write`, `media.upload`, `seo.write`, `domains.write`. Presets: full, content editor (drafts, no publish/delete), editor + publish, read only. A tool outside the groups is not offered to the app at all (`my_access` lists what is allowed), and a limited connection is refused by the REST API when used directly (`403`), so it can only work through MCP. The admin's own permissions still apply on top.

**Uploading from a chat.** `upload_media` takes `{ filename, data (base64 or a data: URL, ≤ ~10 MB) | file: { download_url }, folder?, storage?: 'default'\|'vps'\|'imagekit' }` and returns the file with its `url`, so an attached image can go straight into a post cover, page section or SEO image. For larger files or public links use `upload_media_from_url` (also takes `storage`). Apps that pass chat attachments as `{ download_url }` (ChatGPT, via `openai/fileParams`) need no base64. The request body limit on the MCP endpoint is 16 MB.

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
After responding, the server e-mails per Settings → Form submissions: a copy to `recipients` and,
if `confirmSubmitter`, a thank-you to the first field whose name contains "email" and holds a valid address.
Until that setting is first saved it falls back to the old behaviour (General admin e-mail).

## Settings — `/api/cms/settings` (permission `settings`)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ settings: Settings }` |
| PUT | `/general` | `Settings['general']` | `{ settings }` |
| GET | `/forms` | — | `{ forms: FormMailSettings, smtpConfigured: boolean }` |
| PUT | `/forms` | `FormMailSettings` (400 with per-field `details`, e.g. `recipients[1]`) | `{ forms, smtpConfigured }` |
| POST | `/forms/test` | — | `{ ok: true, messageId, sentTo }`; sends a sample notification to the saved recipients |
| PUT | `/smtp` | `Settings['smtp']` minus `hasPassword`, plus `pass?: string` (blank keeps the saved one) | `{ settings }` |
| POST | `/smtp/test` | `{ to: string }` | `{ ok: true, messageId }` or `502 { error }` with the SMTP error |
| GET | `/server` | — | `{ stats: ServerStats }` |

### Terminal — `/api/cms/settings/terminal`

A shell command inside the CMS container. Needs ALL of: the `server.terminal` switch (off by default, Settings → Advanced), a browser session of an **owner** (API tokens and MCP apps get 403), and the advanced password (`X-PF-Advanced` token from `POST /features/unlock`, else 423). One command at a time per person, 30 per minute; every command is written to the server log.

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ user, hostname, platform, node, cwd, shell, limits, suggestions[] }` |
| POST | `/exec` | `{ command: string (≤ 2000), cwd?: string }` | `{ output, exitCode \| null, cwd, durationMs, timedOut, truncated }`; 30 s and 200 KB limits, no stdin |

### Blog and time zone

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET / PUT | `/api/cms/preferences/blog` | `{ blog: { enabled, postsPerPage, relatedPosts, showReadingTime }, feed: { enabled, items } }` | same shape. `blog.enabled: false` makes `/blog`, the RSS feed and blog sitemaps answer 404 and removes Blog links from the website menus |
| GET | `/api/cms/navigation`, `/api/cms/navigation/:site` | — | responses now include `blogEnabled` (the Navigation editor shows blog links in red when false) |

### Search — `GET /api/cms/search?q=&limit=` (any signed-in admin, switch `search`)

Header search (Ctrl+K). `q` needs 2+ characters; returns `{ q, posts, pages, submissions, media }` (≤ `limit` each, default 6, max 12), each group only if the admin holds the permission and the switch (`search.posts`, `search.pages`, `search.submissions`, `search.media`) is on. Menu items and Settings sections are matched in the browser.

### Reports (dashboard by email and Slack) — `/api/cms/settings/digest` (permission `settings`, switch `digest`)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/` | — | `{ digest, smtpReady, timeZone, nextRun }`; Slack token / webhook are never returned (`hasBotToken`, `hasWebhook`) |
| PUT | `/` | `{ enabled, frequency: 'daily'\|'weekly', time: 'HH:mm', weekday: 0-6, days: 7\|30\|90, sections: { stats, insights, trend, forms, pages, recent }, email: { enabled, recipients[≤20], subjectPrefix }, slack: { enabled, mode: 'bot'\|'webhook', botToken?, webhookUrl?, channels: [{ id, name }] } }` | same as GET |
| POST | `/preview` | the PUT body | `{ subject, html, text }` (nothing saved or sent) |
| POST | `/send` | `{ target: 'all'\|'me' }` (`me` = email only to the signed-in admin) | `{ run, ...GET }` |
| POST | `/slack/channels` | `{ botToken? }` (blank = saved) | `{ team, bot, channels: [{ id, name, private, member }] }` |
| POST | `/slack/webhook-test` | `{ webhookUrl? }` | `{ ok: true }` (posts a hello message) |

The schedule runs on the site time zone (Settings → Site preferences). Each scheduled moment is claimed once (atomic), so restarts never send twice; a run missed by more than 6 hours is skipped. Slack hosts are fixed (`slack.com` API, `hooks.slack.com` webhooks).

## Dashboard — `/api/cms/dashboard` (any signed-in admin)

`GET /?days=7|30|90` (default 30). Each block is omitted (`null` / empty) when the person lacks the permission or its switch in Settings → Advanced → Dashboard is off; `features` says which are on.

```ts
{
  range: { days: number; from: string; to: string; timeZone: string };
  blogEnabled: boolean;              // Settings → Blog switch
  posts: { published: number; draft: number; scheduled: number; total: number };   // scheduled = published with a future publishedAt
  submissions: { total: number; unread: number; last7Days: number; inRange: number; previous: number };
  pages: { published: number; draft: number; bySite: { main: {published; draft}; shop: {published; draft} } } | null;
  charts: {
    submissionsByDay: { date: 'YYYY-MM-DD'; count: number }[] | null;   // site time zone, one row per day
    submissionsByForm: { form: string; count: number }[] | null;
    submissionsByWeekday: { name: string; count: number }[] | null;      // Sunday … Saturday
    topPages: { path: string; count: number }[] | null;
    submissionStatus: { new: number; read: number; archived: number } | null;
    publishedByMonth: { month: 'YYYY-MM'; posts: number; pages: number }[] | null;   // last 6 months
  };
  insights: { id: string; tone: 'critical' | 'warning' | 'info' | 'good'; title: string; detail: string; href?: string; hrefLabel?: string }[];   // up to 7, worst first
  features: Record<'stats' | 'insights' | 'trend' | 'forms' | 'weekday' | 'pages' | 'inbox' | 'content' | 'recent', boolean>;
  recentSubmissions: Submission[];   // 5 newest
  recentPosts: Post[];               // 5 newest, content omitted
}
```

`GET /activity?month=YYYY-MM` → `{ month, timeZone, events: { id, at, day, kind, title, detail, href? }[], truncated }`, what happened on each day (submissions, posts published / scheduled, pages published, edits, uploads). `kind` is `submission | post-published | post-scheduled | page-published | edit | media`. 403 when `dashboard.calendar` is off.

## Public blog API — `/api/cms/public` (no auth, published posts only)

| Method | Path | Query | Returns |
| --- | --- | --- | --- |
| GET | `/posts` | `?page&limit&category&tag&author&year&month&featured=1&exclude&search` | paginated `Post` (content `''`); search covers title, excerpt, tags, authors and content |
| GET | `/posts/:slug` | — | `{ post: Post, related: Post[], previous, next }` or `404` |
| GET | `/categories` | — | `{ items: { name, slug, description, count }[] }` |
| GET | `/tags` | — | `{ items: { name, slug, count }[] }` |
| GET | `/authors` | — | public author cards with post counts |
| GET | `/authors/:slug` | — | `{ author }` or `404` |
| GET | `/archive` | — | post counts by year and month |
| GET | `/sitemap` | — | posts, plus published CMS pages of print-fast.com |

Category slugs are the kebab-case of the name; `?category=` accepts either.

## Health — `GET /api/cms/health` → `{ ok: true, db: 'up' | 'down' }`
