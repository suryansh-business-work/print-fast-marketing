# PrintFast CMS

Blog + form submissions + admin portal for print-fast.com. One container
(`print-fast-cms`, port 9004) mounted onto the marketing domain by Nginx:

| URL | Package | What |
| --- | --- | --- |
| `print-fast.com/admin/` | `cms/admin` | React + MUI admin portal (react-hook-form + Yup, TipTap rich text) |
| `print-fast.com/blog/` | `cms/blog` | Astro, server-rendered on every request with the shared marketing layout |
| `print-fast.com/api/cms/` | `cms/server` | Express + MongoDB API — see [API.md](API.md) |
| `print-fast.com/media/` | `cms/server` | Media library files (images, audio, video, PDF), Docker volume `pf-cms-uploads` on the VPS |
| `print-fast.com/api/cms/mcp` | `cms/server` | MCP server for AI apps (OAuth sign-in + consent at `/admin/connect/…`) |
| page URLs on print-fast.com and shop.print-fast.com | `cms/server` + `cms/blog` | Pages built or imported in Admin → Pages, served before the static site |

## Local development

```bash
# MongoDB: any local mongod, or tunnel the VPS one:
#   ssh -L 27017:127.0.0.1:27017 root@31.220.49.107
export CMS_MONGODB_URI=mongodb://127.0.0.1:27017/printfast_cms
export CMS_ADMIN_EMAIL=admin@print-fast.com CMS_ADMIN_PASSWORD=...   # first boot only
pnpm --filter @print-fast/cms-server dev        # :9004  API (+ built admin/blog if present)
pnpm --filter @print-fast/cms-admin dev         # :9005  /admin/ with hot reload, proxies the API
CMS_API_URL=http://localhost:9004 pnpm --filter @print-fast/cms-blog dev   # :9006 /blog/
```

## Environment (server)

| Variable | Purpose |
| --- | --- |
| `CMS_MONGODB_URI` | MongoDB connection string |
| `CMS_JWT_SECRET` | Session signing + SMTP-password encryption key (32+ chars). Rotating it signs everyone out and clears the saved SMTP password. |
| `CMS_ADMIN_EMAIL` / `CMS_ADMIN_PASSWORD` | Owner account, created **only** when no owner exists |
| `CMS_SMTP_HOST/PORT/USER/PASS/FROM_NAME` | Default SMTP, written to Settings **only** on first boot |
| `CMS_PUBLIC_URL` | Origin used in e-mail links (default `https://print-fast.com`) |
| `CMS_PORT`, `CMS_UPLOADS_DIR`, `CMS_ADMIN_DIST`, `CMS_BLOG_DIST`, `CMS_CORS_ORIGINS` | Paths / ports, defaults suit the Docker image |

After first boot the database is the source of truth: change the admin password,
SMTP and admin e-mail in the portal, not in the environment.

## Website pages

Admin → Pages lists every page of both sites, read from their live sitemaps.
"Edit" on a built-in page imports it as editable sections. Interactive parts (forms, widgets) stay locked and are always served from the original.
New pages are built from sections (hero, rich text, image + text, cards, stats, CTA, FAQ, gallery, video).

Nginx (`scripts/render-nginx.mjs`, the `pages` entry of `print-fast-cms` in `deploy/apps.json`) sends every page URL on both domains to the CMS first.
The CMS answers published pages from an in-memory index and returns a fast `404` for the rest, so Nginx then serves the static site. Files with an extension skip the CMS.
If the CMS is down (`5xx`/timeout), Nginx also falls back to the static site.
A published page is the live page's own HTML with `<main>` swapped, so the header, footer and CSS always match the deployed site.

## SEO, GEO and tracking

Settings → SEO & GEO and Settings → Tracking & pixels hold the site-wide values: business details for structured data and local search, verification codes, AI crawler rules, llms.txt, and GA4/GTM/Ads/Meta/OpenAI/LinkedIn IDs plus custom snippets.
Each page, post and any other URL (via its SEO override) can change its own title, description, keywords, canonical, share tags, robots and JSON-LD.
The CMS applies all of it server-side to every website and blog page (see [API.md](API.md#seo--geo)). Tags wait for cookie consent.

## AI connections (MCP)

Settings → AI connections shows the server URL `https://print-fast.com/api/cms/mcp`.
In Claude: Settings → Connectors → Add custom connector → paste the URL → sign in and approve.
Apps without OAuth can use a personal token instead.
Tools act with the approving admin's permissions and go through the same validation as the portal; see [API.md](API.md#mcp-server--post-apicmsmcp).

## Form submissions

`packages/common/src/config/cms-forms.ts` copies every site form (contact,
home-care, territory-plan, newsletter) to `POST /api/cms/forms/:form`. It is
fire-and-forget — Zoho remains the system of record, and a CMS outage never
blocks a lead.

## Blog import / export

Posts → Export downloads a zip with `posts.json` and every `/media` image the
posts reference. Posts → Import restores such a zip: images are re-checked,
written back to `/media` (renamed if a different file already has the name), and
posts are matched by slug (`merge` overwrites, `skip` keeps existing ones).

## MongoDB on the VPS

`pf-mongo` (mongo:7) on the private Docker network `pf-net`, data in volume
`pf-mongo-data`, port bound to 127.0.0.1 only. Set up once with
[`deploy/remote/mongo-setup.sh`](../deploy/remote/mongo-setup.sh); root
credentials live in `/root/.pf-mongo.env` on the server.

Backup: `docker exec pf-mongo sh -c 'mongodump -u $USER -p $PASS --authenticationDatabase admin --archive' > cms.archive`
