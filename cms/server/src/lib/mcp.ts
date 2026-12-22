/**
 * MCP server for the PrintFast CMS (https://print-fast.com/api/cms/mcp).
 *
 * Every tool calls the CMS REST API over loopback with the caller's own bearer
 * token, so validation, sanitising, permissions and the page index behave
 * exactly as they do in the admin portal.
 */
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { config } from '../config.js';
import { SECTION_TYPES, SITES } from './pageSchema.js';
import { ACCESS_GROUPS, ALWAYS_ALLOWED, INTERNAL_HEADER, INTERNAL_SECRET, toolAllowed } from './mcpAccess.js';

const API = `http://127.0.0.1:${config.port}/api/cms`;

class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(typeof body === 'object' && body && 'error' in body ? String((body as { error: unknown }).error) : `HTTP ${status}`);
  }
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(token: string, method: string, path: string, body?: unknown | FormData, extraHeaders: Record<string, string> = {}): Promise<Json> {
  const isForm = body instanceof FormData;
  const res = await fetch(API + path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      // Revision history credits these changes to "MCP" (middleware/auth.ts).
      'x-pf-via': 'mcp',
      [INTERNAL_HEADER]: INTERNAL_SECRET,
      ...extraHeaders,
      ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data as Json;
}

const ok = (data: unknown, note?: string): CallToolResult => ({
  content: [{ type: 'text', text: (note ? note + '\n\n' : '') + JSON.stringify(data, null, 2) }],
});

const fail = (err: unknown): CallToolResult => {
  if (err instanceof ApiError) {
    const body = err.body as Json;
    const details = body && typeof body === 'object' && body.details ? `\nField errors: ${JSON.stringify(body.details, null, 2)}` : '';
    const extra = body && typeof body === 'object' && body.usedBy ? `\nUsed by: ${JSON.stringify(body.usedBy)}` : '';
    return { isError: true, content: [{ type: 'text', text: `${err.status}: ${err.message}${details}${extra}` }] };
  }
  return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
};

const qs = (q: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

const newSectionId = () => `s${crypto.randomBytes(4).toString('hex')}`;
const withIds = (sections: Json[]) => sections.map((s) => ({ ...s, id: s.id || newSectionId() }));

/** Locked imported sections are big and read-only: show a stub instead of their HTML. */
function slimPage(page: Json) {
  return {
    ...page,
    sections: (page.sections ?? []).map((s: Json) =>
      s.type === 'html' && s.locked
        ? { id: s.id, type: 'html', locked: true, label: s.label, hidden: s.hidden, note: 'Interactive section from the original page (form or widget). It is always served from the live site and cannot be edited; you can move, hide or remove it.' }
        : s,
    ),
  };
}

/** Fields PUT /pages/:id accepts, taken from a stored page. */
const pageBody = (p: Json) => ({
  title: p.title,
  slug: p.slug,
  site: p.site,
  status: p.status,
  ...seoOf(p),
  sections: p.sections ?? [],
});

const postBody = (p: Json) => ({
  title: p.title,
  slug: p.slug,
  excerpt: p.excerpt ?? '',
  content: p.content ?? '',
  coverImage: p.coverImage ?? null,
  coverImageAlt: p.coverImageAlt ?? '',
  categories: p.categories ?? [],
  tags: p.tags ?? [],
  authorName: p.authorName ?? '',
  authors: (p.authors ?? []).map((a: Json) => (typeof a === 'object' && a ? { id: a.id } : a)),
  status: p.status,
  publishedAt: p.publishedAt ?? null,
  featured: !!p.featured,
  ...seoOf(p),
});

const SEO_KEYS = ['seoTitle', 'seoDescription', 'seoKeywords', 'canonical', 'ogTitle', 'ogDescription', 'ogImage', 'noindex', 'nofollow', 'schemaJson'] as const;
const seoOf = (p: Json) => Object.fromEntries(SEO_KEYS.map((k) => [k, p[k] ?? (k === 'noindex' || k === 'nofollow' ? false : '')]));

const getPage = async (t: string, id: string) => (await call(t, 'GET', `/pages/${encodeURIComponent(id)}`)).page as Json;
const putPage = async (t: string, page: Json, changes: Json) =>
  (await call(t, 'PUT', `/pages/${encodeURIComponent(page.id)}`, { ...pageBody(page), ...changes })).page as Json;
const getPost = async (t: string, id: string) => (await call(t, 'GET', `/posts/${encodeURIComponent(id)}`)).post as Json;

const siteOrigin = (site: string) => (config.siteOrigins as Record<string, string>)[site] ?? config.publicUrl;
const pageLinks = (p: Json) => ({
  liveUrl: `${siteOrigin(p.site)}${p.path ?? '/'}`,
  previewUrl: `${config.publicUrl}/admin/preview/${p.id}`,
  editUrl: `${config.publicUrl}/admin/pages/${p.id}`,
});

// ---------------------------------------------------------------------------
// Upload from URL, with a guard against reaching the server's own network.
// ---------------------------------------------------------------------------
const MAX_DOWNLOAD = 100 * 1024 * 1024;

function isPrivate(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivate(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

/** upload_media accepts files up to this size as base64 inside the MCP request. */
const MAX_INLINE_UPLOAD = 10 * 1024 * 1024;

async function download(url: string): Promise<{ data: Blob; name: string }> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Use an http(s) link');
    const addrs = await dns.lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error('That address is not reachable from the CMS');
    const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, u).href;
      continue;
    }
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
    if (Number(res.headers.get('content-length') || 0) > MAX_DOWNLOAD) throw new Error('File is larger than 100 MB');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_DOWNLOAD) throw new Error('File is larger than 100 MB');
      chunks.push(chunk);
    }
    const name = decodeURIComponent(u.pathname.split('/').pop() || 'download').slice(0, 150) || 'download';
    return { data: new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') ?? 'application/octet-stream' }), name };
  }
  throw new Error('Too many redirects');
}

function deepMerge(a: Json, b: Json): Json {
  const out: Json = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && a?.[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? deepMerge(a[k], v) : v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reference text the model can read before building pages.
// ---------------------------------------------------------------------------
const SECTION_GUIDE = `PrintFast page sections. Every section has: id (auto if omitted), type, hidden (bool), background ("white" | "muted" | "navy"), anchor (optional lowercase id for #links).
Links: a site path like /contact-us/ or a full https:// URL. Images: a /media/... URL from upload_media_from_url / list_media, or a full https:// URL. A button needs both its label and its link.

- hero: eyebrow(60), heading* (160), subheading(400), image, imageAlt, align "left"|"center", primaryLabel+primaryHref, secondaryLabel+secondaryHref
- richText: heading(160), body* (HTML: p, h2, h3, ul, ol, li, a, strong, em, blockquote, img, table), width "narrow"|"wide"
- imageText: eyebrow, heading*, body (HTML), image*, imageAlt, imagePosition "left"|"right", ctaLabel+ctaHref
- cards: eyebrow, heading, intro(400), columns 2|3|4, items* [1-12] of {title*, text(400), image, imageAlt, linkLabel+href}
- stats: heading, items* [1-6] of {value* (20, e.g. "10k+"), label* (80)}
- cta: heading*, text(400), primaryLabel+primaryHref, secondaryLabel+secondaryHref
- faq: heading, intro, items* [1-30] of {question*, answer* (2000)}
- gallery: heading, columns 2|3|4, items* [1-24] of {src*, alt, caption}
- video: heading, url* (YouTube or Vimeo link), caption
- html: label, html (cleaned HTML using the site's Tailwind classes). Only in imported pages; locked html sections are interactive parts of the original page and can't be changed.

Pages: site "main" (print-fast.com) or "shop" (shop.print-fast.com); slug "" is the home page, otherwise like "services/yard-signs". New pages start as drafts: check previewUrl, then publish_page. To change a page that already exists on the website (not built in the CMS), call import_site_page first: it makes an editable copy that replaces the original when published; deleting the copy restores the original.
SEO: pages and posts take seoTitle, seoDescription, seoKeywords, canonical, ogTitle, ogDescription, ogImage, noindex, nofollow, schemaJson. Built-in website pages and blog listings: get_url_seo / set_url_seo. Site-wide: get_seo_settings / update_seo_settings. FAQ sections automatically produce FAQPage structured data.
Blog posts: content is HTML; categories/tags are names (created on save); authors are author ids or names (up to 5). Recommended cover image: 1600x900 (16:9), at least 1200x630, JPG/WebP under 500 KB.`;

const sectionInput = z
  .object({ type: z.enum(SECTION_TYPES), id: z.string().max(40).optional() })
  .passthrough()
  .describe('A section object. Read the "section_reference" tool for the fields of each type.');

const seoFields = {
  seoTitle: z.string().max(70).optional().describe('Search result title (the site name is added automatically)'),
  seoDescription: z.string().max(200).optional().describe('Meta description, ideally 70-160 characters'),
  seoKeywords: z.string().max(300).optional().describe('Comma separated'),
  canonical: z.string().optional().describe('Canonical URL or path; leave empty for the page itself'),
  ogTitle: z.string().max(95).optional(),
  ogDescription: z.string().max(200).optional(),
  ogImage: z.string().optional().describe('Social share image, 1200x630'),
  noindex: z.boolean().optional(),
  nofollow: z.boolean().optional(),
  schemaJson: z.string().optional().describe('Extra JSON-LD (object or array) added to the page'),
};

// ---------------------------------------------------------------------------
export function buildMcpServer(token: string, access: string[] | null = null) {
  const server = new McpServer(
    { name: 'printfast-cms', title: 'PrintFast CMS', version: '1.0.0' },
    {
      instructions:
        'Manage the PrintFast websites (print-fast.com and shop.print-fast.com) and the blog at print-fast.com/blog. Read section_reference before building or editing pages. Changes go live only when a page or post is published; prefer drafts and give the user the previewUrl, and confirm with the user before publishing or deleting.',
    },
  );

  const tool = <S extends z.ZodRawShape>(
    name: string,
    meta: { title: string; description: string; readOnly?: boolean; destructive?: boolean; fileParams?: string[] },
    shape: S,
    run: (args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<CallToolResult>,
  ) =>
    // A connection limited to some access groups (lib/mcpAccess.ts) is not even offered the other tools.
    !toolAllowed(name, access) ? undefined : server.registerTool(
      name,
      {
        title: meta.title,
        description: meta.description,
        inputSchema: shape,
        annotations: { readOnlyHint: !!meta.readOnly, destructiveHint: !!meta.destructive, openWorldHint: false },
        // ChatGPT: lets a chat attachment arrive as {download_url, file_id} in the named parameters.
        ...(meta.fileParams ? { _meta: { 'openai/fileParams': meta.fileParams } } : {}),
      },
      (async (args: z.objectOutputType<S, z.ZodTypeAny>) => {
        try {
          return await run(args);
        } catch (err) {
          return fail(err);
        }
      }) as never,
    );

  const t = token;

  // --- account / overview ----------------------------------------------------
  tool('whoami', { title: 'Who am I', description: 'The PrintFast admin this connection acts for and what they may change.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/auth/me')),
  );
  tool('my_access', { title: 'What this connection may do', description: 'The actions this AI connection is allowed (set in the CMS under Settings → AI connections). Tools outside it are not offered.', readOnly: true }, {}, async () => {
    const groups = ACCESS_GROUPS.filter((g) => !access || access.includes(g.key));
    return ok({ fullAccess: !access, allowed: groups.map((g) => ({ key: g.key, label: g.label, tools: g.tools })), alwaysAllowed: ALWAYS_ALLOWED }, access ? 'Limited access. Ask the site owner to widen it in Settings → AI connections if you need more.' : 'Full access: everything this admin may do.');
  });
  tool('section_reference', { title: 'Section reference', description: 'Fields of every page section type, and how pages, imports and posts work. Read this before creating or editing pages.', readOnly: true }, {}, async () =>
    ({ content: [{ type: 'text', text: SECTION_GUIDE }] }),
  );

  // --- pages ---------------------------------------------------------------------
  tool('list_pages', { title: 'List CMS pages', description: 'Pages managed in the CMS (built or imported).', readOnly: true }, {
    site: z.enum(SITES).optional(),
    search: z.string().optional(),
    status: z.enum(['draft', 'published']).optional(),
    page: z.number().int().min(1).optional(),
  }, async (a) => {
    const data = await call(t, 'GET', `/pages${qs({ ...a, limit: 50 })}`);
    return ok({ ...data, items: data.items.map((p: Json) => ({ ...p, ...pageLinks(p) })) });
  });

  tool('list_site_pages', { title: 'List website pages', description: 'Every page on the live website (from its sitemap), with the CMS page that manages it if any. Use import_site_page to edit one that has none.', readOnly: true }, {
    site: z.enum(SITES).default('main'),
  }, async (a) => ok(await call(t, 'GET', `/pages/site-pages${qs(a)}`)));

  tool('import_site_page', { title: 'Import a website page', description: 'Make an editable CMS copy of an existing website page, section by section. It replaces the original once published.', }, {
    site: z.enum(SITES).default('main'),
    path: z.string().describe('Page path, e.g. "/who-we-are/" or "/" for home'),
  }, async (a) => {
    const data = await call(t, 'POST', '/pages/import', a);
    return ok({ ...slimPage(data.page), ...pageLinks(data.page) }, data.existing ? 'This page was already imported; returning the existing copy.' : 'Imported as a draft.');
  });

  tool('get_page', { title: 'Get a page', description: 'A CMS page with all its sections.', readOnly: true }, { id: z.string() }, async (a) => {
    const page = await getPage(t, a.id);
    return ok({ ...slimPage(page), ...pageLinks(page) });
  });

  tool('create_page', { title: 'Create a page', description: 'Create a new page from sections. Starts as a draft unless status is "published".' }, {
    title: z.string().max(160),
    slug: z.string().describe('URL path without slashes at the ends, e.g. "services/yard-signs". "" is the home page.'),
    site: z.enum(SITES).default('main'),
    status: z.enum(['draft', 'published']).default('draft'),
    ...seoFields,
    sections: z.array(sectionInput).max(80).default([]),
  }, async (a) => {
    const page = (await call(t, 'POST', '/pages', { ...a, sections: withIds(a.sections as Json[]) })).page;
    return ok({ ...slimPage(page), ...pageLinks(page) }, `Created${page.status === 'draft' ? ' as a draft' : ' and published'}.`);
  });

  tool('update_page', { title: 'Update a page', description: 'Change page settings and/or replace the whole section list. Fields left out keep their value. For one section, prefer update_section.' }, {
    id: z.string(),
    title: z.string().max(160).optional(),
    slug: z.string().optional(),
    site: z.enum(SITES).optional(),
    status: z.enum(['draft', 'published']).optional(),
    ...seoFields,
    sections: z.array(sectionInput).max(80).optional(),
  }, async ({ id, ...changes }) => {
    const page = await getPage(t, id);
    if (changes.sections) changes.sections = withIds(changes.sections as Json[]) as typeof changes.sections;
    const saved = await putPage(t, page, Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)));
    return ok({ ...slimPage(saved), ...pageLinks(saved) }, 'Saved.');
  });

  tool('add_section', { title: 'Add a section', description: 'Add one section to a page, at a position (0 = top; default end).' }, {
    pageId: z.string(),
    section: sectionInput,
    position: z.number().int().min(0).optional(),
  }, async (a) => {
    const page = await getPage(t, a.pageId);
    const sections = [...page.sections];
    const section = { ...(a.section as Json), id: (a.section as Json).id || newSectionId() };
    sections.splice(a.position ?? sections.length, 0, section);
    const saved = await putPage(t, page, { sections });
    return ok({ sectionId: section.id, sections: slimPage(saved).sections.map((s: Json) => ({ id: s.id, type: s.type })), ...pageLinks(saved) }, 'Section added.');
  });

  tool('update_section', { title: 'Update a section', description: 'Change fields of one section; fields left out keep their value. Arrays (items) are replaced whole.' }, {
    pageId: z.string(),
    sectionId: z.string(),
    changes: z.record(z.any()).describe('Fields to set, e.g. {"heading": "New heading"}'),
  }, async (a) => {
    const page = await getPage(t, a.pageId);
    const i = page.sections.findIndex((s: Json) => s.id === a.sectionId);
    if (i < 0) throw new Error(`No section ${a.sectionId} on this page`);
    if (page.sections[i].locked) throw new Error('This section is interactive and comes from the live page; it cannot be edited (you can hide, move or remove it).');
    const sections = [...page.sections];
    sections[i] = { ...sections[i], ...a.changes, id: a.sectionId, type: sections[i].type };
    const saved = await putPage(t, page, { sections });
    return ok(slimPage(saved).sections[i], 'Section saved.');
  });

  tool('set_section_hidden', { title: 'Hide or show a section', description: 'Hide a section without deleting it, or show it again.' }, {
    pageId: z.string(),
    sectionId: z.string(),
    hidden: z.boolean(),
  }, async (a) => {
    const page = await getPage(t, a.pageId);
    const sections = page.sections.map((s: Json) => (s.id === a.sectionId ? { ...s, hidden: a.hidden } : s));
    if (!page.sections.some((s: Json) => s.id === a.sectionId)) throw new Error(`No section ${a.sectionId} on this page`);
    await putPage(t, page, { sections });
    return ok({ sectionId: a.sectionId, hidden: a.hidden });
  });

  tool('move_section', { title: 'Move a section', description: 'Move a section to a new position (0 = top).' }, {
    pageId: z.string(),
    sectionId: z.string(),
    position: z.number().int().min(0),
  }, async (a) => {
    const page = await getPage(t, a.pageId);
    const sections = [...page.sections];
    const i = sections.findIndex((s: Json) => s.id === a.sectionId);
    if (i < 0) throw new Error(`No section ${a.sectionId} on this page`);
    const [moved] = sections.splice(i, 1);
    sections.splice(Math.min(a.position, sections.length), 0, moved);
    const saved = await putPage(t, page, { sections });
    return ok(saved.sections.map((s: Json) => ({ id: s.id, type: s.type })));
  });

  tool('remove_section', { title: 'Remove a section', description: 'Delete one section from a page.', destructive: true }, {
    pageId: z.string(),
    sectionId: z.string(),
  }, async (a) => {
    const page = await getPage(t, a.pageId);
    const sections = page.sections.filter((s: Json) => s.id !== a.sectionId);
    if (sections.length === page.sections.length) throw new Error(`No section ${a.sectionId} on this page`);
    const saved = await putPage(t, page, { sections });
    return ok(saved.sections.map((s: Json) => ({ id: s.id, type: s.type })), 'Section removed.');
  });

  tool('publish_page', { title: 'Publish or unpublish a page', description: 'Publish a page so it is live on the website, or set it back to draft. Confirm with the user first.' }, {
    id: z.string(),
    publish: z.boolean().default(true),
  }, async (a) => {
    const page = await getPage(t, a.id);
    const saved = await putPage(t, page, { status: a.publish ? 'published' : 'draft' });
    return ok({ id: saved.id, status: saved.status, ...pageLinks(saved) });
  });

  tool('duplicate_page', { title: 'Duplicate a page', description: 'Copy a page as a new draft.' }, { id: z.string() }, async (a) => {
    const page = (await call(t, 'POST', `/pages/${encodeURIComponent(a.id)}/duplicate`)).page;
    return ok({ ...slimPage(page), ...pageLinks(page) });
  });

  tool('delete_page', { title: 'Delete a page', description: 'Delete a CMS page. For an imported page the original website page comes back. Confirm with the user first.', destructive: true }, { id: z.string() }, async (a) =>
    ok(await call(t, 'DELETE', `/pages/${encodeURIComponent(a.id)}`)),
  );

  // --- blog posts ----------------------------------------------------------------
  tool('list_posts', { title: 'List blog posts', description: 'Blog posts, newest first.', readOnly: true }, {
    search: z.string().optional().describe('Matches title, slug, excerpt and tags'),
    status: z.enum(['draft', 'published']).optional(),
    category: z.string().optional(),
    page: z.number().int().min(1).optional(),
  }, async (a) => {
    const data = await call(t, 'GET', `/posts${qs({ ...a, limit: 50 })}`);
    return ok(data);
  });

  tool('get_post', { title: 'Get a blog post', description: 'A blog post with its full HTML content.', readOnly: true }, { id: z.string() }, async (a) => ok(await getPost(t, a.id)));

  tool('blog_meta', { title: 'Blog categories, tags and authors', description: 'Names in use, to keep new posts consistent.', readOnly: true }, {}, async () => ok(await call(t, 'GET', '/posts/meta')));

  const postFields = {
    excerpt: z.string().max(300).optional(),
    content: z.string().optional().describe('HTML: p, h2, h3, ul, ol, li, a, strong, em, blockquote, img, table, figure'),
    coverImage: z.string().nullable().optional().describe('/media/... or https:// image. Best 1600x900.'),
    coverImageAlt: z.string().max(200).optional(),
    categories: z.array(z.string()).max(10).optional(),
    tags: z.array(z.string()).max(30).optional(),
    authors: z.array(z.string()).max(5).optional().describe('Author ids or names'),
    featured: z.boolean().optional(),
    publishedAt: z.string().optional().describe('ISO date; in the future schedules the post'),
    ...seoFields,
  };

  tool('create_post', { title: 'Create a blog post', description: 'Write a new blog post. Starts as a draft unless status is "published".' }, {
    title: z.string().max(160),
    slug: z.string().optional(),
    status: z.enum(['draft', 'published']).default('draft'),
    ...postFields,
  }, async (a) => {
    const post = (await call(t, 'POST', '/posts', a)).post;
    return ok({ ...post, editUrl: `${config.publicUrl}/admin/posts/${post.id}`, url: `${config.publicUrl}/blog/${post.slug}/` }, 'Created.');
  });

  tool('update_post', { title: 'Update a blog post', description: 'Change a blog post; fields left out keep their value.' }, {
    id: z.string(),
    title: z.string().max(160).optional(),
    slug: z.string().optional(),
    status: z.enum(['draft', 'published']).optional(),
    ...postFields,
  }, async ({ id, ...changes }) => {
    const post = await getPost(t, id);
    const body = { ...postBody(post), ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) };
    const saved = (await call(t, 'PUT', `/posts/${encodeURIComponent(id)}`, body)).post;
    return ok({ id: saved.id, slug: saved.slug, status: saved.status, url: `${config.publicUrl}/blog/${saved.slug}/` }, 'Saved.');
  });

  tool('publish_post', { title: 'Publish or unpublish a post', description: 'Publish a blog post, or set it back to draft. Confirm with the user first.' }, {
    id: z.string(),
    publish: z.boolean().default(true),
  }, async (a) => {
    const post = await getPost(t, a.id);
    const saved = (await call(t, 'PUT', `/posts/${encodeURIComponent(a.id)}`, { ...postBody(post), status: a.publish ? 'published' : 'draft' })).post;
    return ok({ id: saved.id, status: saved.status, url: `${config.publicUrl}/blog/${saved.slug}/` });
  });

  tool('delete_post', { title: 'Delete a blog post', description: 'Delete a blog post. Confirm with the user first.', destructive: true }, { id: z.string() }, async (a) =>
    ok(await call(t, 'DELETE', `/posts/${encodeURIComponent(a.id)}`)),
  );

  // --- categories & tags -----------------------------------------------------------
  const kind = z.enum(['category', 'tag']);
  tool('list_terms', { title: 'List categories or tags', description: 'Blog categories or tags with post counts.', readOnly: true }, { kind }, async (a) =>
    ok(await call(t, 'GET', `/taxonomies/${a.kind}`)),
  );
  tool('create_term', { title: 'Create a category or tag', description: 'Add a blog category or tag.' }, {
    kind,
    name: z.string().max(60),
    slug: z.string().optional(),
    description: z.string().max(300).optional(),
  }, async ({ kind: k, ...body }) => ok(await call(t, 'POST', `/taxonomies/${k}`, body)));
  tool('update_term', { title: 'Rename or describe a category or tag', description: 'Renaming updates every post that uses it.' }, {
    kind,
    id: z.string(),
    name: z.string().max(60),
    slug: z.string().optional(),
    description: z.string().max(300).optional(),
  }, async ({ kind: k, id, ...body }) => ok(await call(t, 'PUT', `/taxonomies/${k}/${encodeURIComponent(id)}`, body)));
  tool('delete_term', { title: 'Delete a category or tag', description: 'Removes it from every post. Confirm with the user first.', destructive: true }, { kind, id: z.string() }, async (a) =>
    ok(await call(t, 'DELETE', `/taxonomies/${a.kind}/${encodeURIComponent(a.id)}`)),
  );

  // --- authors -------------------------------------------------------------------
  const authorFields = {
    role: z.string().max(120).optional(),
    bio: z.string().max(1000).optional(),
    avatar: z.string().optional(),
    email: z.string().optional(),
    website: z.string().optional(),
    social: z.object({ linkedin: z.string(), twitter: z.string(), facebook: z.string(), instagram: z.string() }).partial().optional(),
  };
  tool('list_authors', { title: 'List authors', description: 'Blog authors with post counts.', readOnly: true }, {}, async () => ok(await call(t, 'GET', '/authors')));
  tool('create_author', { title: 'Create an author', description: 'Add a blog author profile.' }, { name: z.string().max(120), slug: z.string().optional(), ...authorFields }, async (a) =>
    ok(await call(t, 'POST', '/authors', a)),
  );
  tool('update_author', { title: 'Update an author', description: 'Change an author profile; fields left out keep their value.' }, { id: z.string(), name: z.string().max(120).optional(), slug: z.string().optional(), ...authorFields }, async ({ id, ...changes }) => {
    const current = (await call(t, 'GET', `/authors/${encodeURIComponent(id)}`)).author as Json;
    const { name, slug, role, bio, avatar, email, website, social } = current;
    const body = { name, slug, role, bio, avatar, email, website, social, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) };
    return ok(await call(t, 'PUT', `/authors/${encodeURIComponent(id)}`, body));
  });
  tool('delete_author', { title: 'Delete an author', description: 'Delete an author and remove them from their posts. Confirm with the user first.', destructive: true }, { id: z.string() }, async (a) =>
    ok(await call(t, 'DELETE', `/authors/${encodeURIComponent(a.id)}`)),
  );

  // --- SEO & GEO ---------------------------------------------------------------------
  tool('get_url_seo', { title: 'SEO of any page address', description: 'Current title, description and social tags of a page on the website (as built), plus its SEO override if one is set. Works for built-in pages and blog listings; CMS pages and posts have their own SEO fields.', readOnly: true }, {
    site: z.enum(SITES).default('main'),
    path: z.string().describe('e.g. "/about-us/" or "/"'),
  }, async (a) => ok(await call(t, 'GET', `/seo/inspect${qs(a)}`)));

  tool('set_url_seo', { title: 'Set SEO of a page address', description: 'Override the SEO title, description, social tags, robots or structured data of any page address (built-in website pages, blog listings). Fields left out stay as they are; empty strings fall back to what the page was built with. Applies within a minute, no redeploy.' }, {
    site: z.enum(SITES).default('main'),
    path: z.string(),
    ...seoFields,
  }, async ({ site, path, ...fields }) => {
    const current = (await call(t, 'GET', `/seo/inspect${qs({ site, path })}`)).override as Json | null;
    const body = { site, path, ...(current ? seoOf(current) : {}), ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) };
    const res = current
      ? await call(t, 'PUT', `/seo/overrides/${current.id}`, body)
      : await call(t, 'POST', '/seo/overrides', body);
    return ok(res.item, 'Saved. It applies to the live page within about a minute.');
  });

  tool('reset_url_seo', { title: 'Reset SEO of a page address', description: 'Remove an SEO override so the page uses what it was built with.', destructive: true }, {
    site: z.enum(SITES).default('main'),
    path: z.string(),
  }, async (a) => {
    const current = (await call(t, 'GET', `/seo/inspect${qs(a)}`)).override as Json | null;
    if (!current) return ok({ ok: true }, 'There was no override for this address.');
    return ok(await call(t, 'DELETE', `/seo/overrides/${current.id}`));
  });

  tool('list_url_seo', { title: 'List SEO overrides', description: 'Every page address with custom SEO.', readOnly: true }, {
    site: z.enum(SITES).optional(),
    search: z.string().optional(),
  }, async (a) => ok(await call(t, 'GET', `/seo/overrides${qs(a)}`)));

  tool('get_seo_settings', { title: 'Site-wide SEO & GEO settings', description: 'Site name, title template, business details used for structured data and local SEO, verification codes, robots/AI crawler rules and llms.txt.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/settings/seo')),
  );

  tool('update_seo_settings', { title: 'Update site-wide SEO & GEO settings', description: 'Change site-wide SEO settings. Pass only the parts to change; they are merged into the current settings. Needs the settings permission. Confirm with the user first.' }, {
    changes: z.record(z.any()).describe('Partial settings object, same shape as get_seo_settings returns'),
  }, async (a) => {
    const current = (await call(t, 'GET', '/settings/seo')).seo as Json;
    const merged = deepMerge(current, a.changes);
    return ok(await call(t, 'PUT', '/settings/seo', merged), 'Saved.');
  });

  // --- media ---------------------------------------------------------------------
  tool('list_media', { title: 'List media', description: 'Files in the media library (images, audio, video, PDFs). Use their url in pages and posts.', readOnly: true }, {
    folder: z.string().optional().describe('Folder id; omit for the top level'),
    search: z.string().optional(),
    kind: z.enum(['image', 'audio', 'video', 'pdf']).optional(),
    page: z.number().int().min(1).optional(),
  }, async (a) => ok(await call(t, 'GET', `/media${qs({ ...a, limit: 60 })}`)));

  tool('upload_media_from_url', { title: 'Upload media from a link', description: 'Download a public image, audio, video or PDF file into the media library and get its /media/... URL.' }, {
    url: z.string().url(),
    filename: z.string().max(150).optional(),
    folder: z.string().optional().describe('Folder id'),
    storage: z.enum(['default', 'vps', 'imagekit']).default('default').describe('Where to keep it: the site default, this server (vps) or ImageKit'),
  }, async (a) => {
    const { data, name } = await download(a.url);
    const form = new FormData();
    form.append('file', data, a.filename || name);
    const res = await call(t, 'POST', `/media${qs({ folder: a.folder, storage: a.storage === 'default' ? undefined : a.storage })}`, form);
    const file = res.file as Json;
    return ok({ ...file, absoluteUrl: file?.url?.startsWith('/') ? config.publicUrl + file.url : file?.url });
  });

  tool('upload_media', {
    title: 'Upload a file from the chat',
    description:
      'Save a file the user attached in the chat (or any file you have) into the media library and get its URL for pages and posts. Give the file as base64 in "data" (a data: URL also works), or as "file" with a download_url when the app provides one. Up to about 10 MB; for bigger files or public links use upload_media_from_url. Images are checked and renamed safely. Result has url (/media/... or an ImageKit link) to use in coverImage, image sections and ogImage.',
    fileParams: ['file'],
  }, {
    filename: z.string().min(1).max(150).describe('Name with extension, e.g. "banner.png"'),
    data: z.string().optional().describe('The file as base64 text, or a data:<mime>;base64,... URL'),
    file: z.object({ download_url: z.string().url(), file_id: z.string().optional() }).passthrough().optional().describe('A chat attachment reference ({download_url, file_id}) from apps that pass files this way'),
    folder: z.string().optional().describe('Folder id'),
    storage: z.enum(['default', 'vps', 'imagekit']).default('default').describe('Where to keep it: the site default, this server (vps) or ImageKit'),
  }, async (a) => {
    let data: Blob;
    let name = a.filename;
    if (a.data) {
      const m = /^data:([^;,]+)?(;base64)?,/i.exec(a.data);
      const b64 = (m ? a.data.slice(m[0].length) : a.data).replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(b64) || !b64) throw new Error('"data" must be base64 text');
      const buf = Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
      if (buf.length > MAX_INLINE_UPLOAD) throw new Error('Too large to send inline (limit about 10 MB). Use upload_media_from_url with a public link instead.');
      data = new Blob([buf as BlobPart], { type: m?.[1] || 'application/octet-stream' });
    } else if (a.file?.download_url) {
      data = (await download(a.file.download_url)).data;
    } else {
      throw new Error('Send the file as "data" (base64) or "file" ({download_url}).');
    }
    const form = new FormData();
    form.append('file', data, name);
    const res = await call(t, 'POST', `/media${qs({ folder: a.folder, storage: a.storage === 'default' ? undefined : a.storage })}`, form);
    const file = res.file as Json;
    return ok({ ...file, absoluteUrl: file?.url?.startsWith('/') ? config.publicUrl + file.url : file?.url });
  });

  tool('media_storage', { title: 'Storage use', description: 'Disk and media library usage.', readOnly: true }, {}, async () => ok(await call(t, 'GET', '/media/storage')));

  // --- form submissions (read only) ------------------------------------------------
  tool('list_submissions', { title: 'List form submissions', description: 'Website form submissions, newest first.', readOnly: true }, {
    form: z.string().optional(),
    status: z.enum(['new', 'read', 'archived', 'all']).optional(),
    search: z.string().optional(),
    from: z.string().optional().describe('YYYY-MM-DD'),
    to: z.string().optional().describe('YYYY-MM-DD'),
    page: z.number().int().min(1).optional(),
  }, async (a) => ok(await call(t, 'GET', `/submissions${qs({ ...a, limit: 50 })}`)));

  tool('get_submission', { title: 'Get a form submission', description: 'One form submission with all its fields.', readOnly: true }, { id: z.string() }, async (a) =>
    ok(await call(t, 'GET', `/submissions/${encodeURIComponent(a.id)}`)),
  );

  // --- version history (pages and posts) --------------------------------------------
  const revisionNote = 'The newest 20 versions are kept. "via" says who saved each one: admin (a person signed in), mcp (an AI app like this one), api (a personal API token); "editor" says which editor (legacy, live, ai, restore, json-import, import).';

  tool('list_page_revisions', { title: 'Page version history', description: 'Saved versions of a page, newest first: who changed it, how (person, MCP app or API) and what changed. ' + revisionNote, readOnly: true }, { id: z.string().describe('Page id') }, async (a) => {
    const data = await call(t, 'GET', `/pages/${encodeURIComponent(a.id)}/revisions`);
    return ok({
      ...data,
      items: data.items.map((r: Json) => ({ ...r, previewUrl: `${config.publicUrl}/admin/preview/${a.id}?rev=${r.id}` })),
    });
  });

  tool('get_page_revision', { title: 'Get a page version', description: 'One saved version of a page with its full content (title, SEO and sections).', readOnly: true }, {
    id: z.string().describe('Page id'),
    revision: z.string().describe('Revision id from list_page_revisions'),
  }, async (a) => {
    const { revision } = await call(t, 'GET', `/pages/${encodeURIComponent(a.id)}/revisions/${encodeURIComponent(a.revision)}`);
    return ok({ ...revision, snapshot: slimPage(revision.snapshot ?? {}), previewUrl: `${config.publicUrl}/admin/preview/${a.id}?rev=${revision.id}` });
  });

  tool('restore_page_revision', { title: 'Restore a page version', description: 'Put back the content (title, SEO, sections) of an earlier version. The address and published status stay; the restore is saved as a new version. Confirm with the user first.' }, {
    id: z.string().describe('Page id'),
    revision: z.string().describe('Revision id from list_page_revisions'),
  }, async (a) => {
    const data = await call(t, 'POST', `/pages/${encodeURIComponent(a.id)}/revisions/${encodeURIComponent(a.revision)}/restore`);
    return ok({ ...slimPage(data.page), ...pageLinks(data.page) }, `Version ${data.restoredVersion} restored.`);
  });

  tool('section_preview_url', { title: 'Live view of one section', description: 'A link that shows one section of a page (inside the site header and footer), as saved now or in an earlier version. Only signed-in admins can open it.', readOnly: true }, {
    id: z.string().describe('Page id'),
    section: z.string().describe('Section id'),
    revision: z.string().optional().describe('Revision id; omit for the current saved page'),
  }, async (a) => {
    const page = await getPage(t, a.id);
    if (!(page.sections ?? []).some((s: Json) => s.id === a.section) && !a.revision) throw new Error('That section is not on this page');
    return ok({ url: `${config.publicUrl}/admin/preview/${a.id}?section=${encodeURIComponent(a.section)}${a.revision ? `&rev=${encodeURIComponent(a.revision)}` : ''}` });
  });

  tool('list_post_revisions', { title: 'Blog post version history', description: 'Saved versions of a blog post, newest first, with who changed it and how. ' + revisionNote, readOnly: true }, { id: z.string().describe('Post id') }, async (a) =>
    ok(await call(t, 'GET', `/posts/${encodeURIComponent(a.id)}/revisions`)),
  );

  tool('get_post_revision', { title: 'Get a blog post version', description: 'One saved version of a blog post with its full content.', readOnly: true }, {
    id: z.string().describe('Post id'),
    revision: z.string(),
  }, async (a) => ok(await call(t, 'GET', `/posts/${encodeURIComponent(a.id)}/revisions/${encodeURIComponent(a.revision)}`)));

  tool('restore_post_revision', { title: 'Restore a blog post version', description: 'Put back the content of an earlier version of a post. Whether it is published stays; the restore is saved as a new version. Confirm with the user first.' }, {
    id: z.string().describe('Post id'),
    revision: z.string(),
  }, async (a) => {
    const data = await call(t, 'POST', `/posts/${encodeURIComponent(a.id)}/revisions/${encodeURIComponent(a.revision)}/restore`);
    return ok(data.post, `Version ${data.restoredVersion} restored.`);
  });

  // --- page JSON import / export -------------------------------------------------------
  tool('export_page_json', { title: 'Export a page as JSON', description: 'The page (title, SEO and sections) in the CMS JSON export format, to copy it to another page or keep a backup.', readOnly: true }, { id: z.string() }, async (a) =>
    ok(await call(t, 'GET', `/pages/${encodeURIComponent(a.id)}/export`)),
  );

  tool('import_page_json', { title: 'Import a page from JSON', description: 'Create a new draft page from a JSON export (export_page_json), or replace the content of an existing page with it (targetId). Replacing keeps that page\'s address and status. Confirm with the user before replacing.' }, {
    data: z.record(z.any()).describe('The export file object ({format, page}) or just its "page" object'),
    targetId: z.string().optional().describe('Page id whose content to replace; omit to create a new page'),
    publish: z.boolean().optional().describe('For a new page: publish right away'),
  }, async (a) => {
    const data = await call(t, 'POST', '/pages/import-json', a);
    return ok({ ...slimPage(data.page), ...pageLinks(data.page) }, a.targetId ? 'Page content replaced.' : 'Imported as a new page.');
  });

  // --- feature switches ----------------------------------------------------------------
  tool('feature_switches', { title: 'Which CMS features are on', description: 'Features the site owner switched on or off (Settings → Advanced). Tools for a switched-off feature answer 403. Switches can only be changed in the admin portal.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/features')),
  );

  // --- OpenAI writing (needs a tested OpenAI key in Settings → OpenAI) ------------------
  tool('ai_status', { title: 'Is OpenAI writing available', description: 'Whether the site owner connected and tested an OpenAI key, so ai_write_blog_post and ai_edit_page work.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/ai/status')),
  );

  tool('ai_write_blog_post', { title: 'Write a blog post with OpenAI', description: 'Have the site\'s own OpenAI connection draft a full blog post (title, excerpt, HTML content, tags, categories, SEO). With create=true it is saved as a draft post; otherwise only returned.' }, {
    prompt: z.string().min(5).max(4000),
    tone: z.string().max(80).optional(),
    length: z.enum(['short', 'medium', 'long']).optional(),
    keywords: z.array(z.string().max(80)).max(20).optional(),
    create: z.boolean().default(false).describe('Save the draft as a new unpublished post'),
  }, async ({ create, ...a }) => {
    const { draft } = await call(t, 'POST', '/ai/blog', a);
    if (!create) return ok(draft, 'Draft only, not saved. Call again with create=true, or create_post with it.');
    const post = (await call(t, 'POST', '/posts', { ...draft, status: 'draft' }, { 'x-pf-editor': 'ai' })).post;
    return ok(post, 'Saved as a draft post.');
  });

  tool('ai_edit_page', { title: 'Edit a page with OpenAI', description: 'Have the site\'s own OpenAI connection change a page (or one section) from an instruction. With apply=true the result is saved (history shows it as an AI edit); otherwise the proposed sections are returned.' }, {
    id: z.string().describe('Page id'),
    prompt: z.string().min(3).max(4000),
    sectionId: z.string().optional().describe('Only change this section'),
    apply: z.boolean().default(false),
  }, async (a) => {
    const page = await getPage(t, a.id);
    const result = await call(t, 'POST', '/ai/page', { prompt: a.prompt, sectionId: a.sectionId, page: { ...pageBody(page) } });
    if (!a.apply) return ok({ summary: result.summary, changedSectionIds: result.changedSectionIds, proposed: slimPage(result.page) }, 'Proposal only, not saved. Call again with apply=true to save it.');
    const saved = await call(t, 'PUT', `/pages/${encodeURIComponent(page.id)}`, { ...pageBody(page), ...result.page }, { 'x-pf-editor': 'ai' });
    return ok({ ...slimPage(saved.page), ...pageLinks(saved.page), summary: result.summary }, 'Saved.');
  });

  // --- navigation menus --------------------------------------------------------------------
  const site = z.enum(SITES);
  tool('get_navigation', { title: 'Website menus', description: 'Header (primary, desktop and mobile) and footer menus of a site as managed in the CMS. A menu only replaces the built-in one when enabled is true.', readOnly: true }, { site }, async (a) =>
    ok(await call(t, 'GET', `/navigation/${a.site}`)),
  );
  tool('import_navigation', { title: 'Read menus from the live site', description: 'Parse the menus currently on the live website, to start editing from them. Not saved: pass the result to update_navigation.', readOnly: true }, { site }, async (a) =>
    ok(await call(t, 'POST', `/navigation/${a.site}/import`)),
  );
  tool('update_navigation', { title: 'Save website menus', description: 'Replace the menus of a site. Items: {label, href, newTab, children[]}. Set enabled=true on a menu to make it replace the built-in one on every page. Confirm with the user first.' }, {
    site,
    menus: z.array(z.record(z.any())).describe('Menus in the shape get_navigation returns'),
  }, async (a) => ok(await call(t, 'PUT', `/navigation/${a.site}`, { menus: a.menus }), 'Saved.'));

  // --- redirects ---------------------------------------------------------------------------
  tool('list_redirects', { title: 'List redirects', description: 'URL redirects (301/302/307/308) with hit counts.', readOnly: true }, {}, async () => ok(await call(t, 'GET', '/redirects')));
  tool('create_redirect', { title: 'Add a redirect', description: 'Send an old address to a new one. from: path (trailing * = wildcard); to: path or URL (* = matched rest).' }, {
    from: z.string(), to: z.string(), type: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
    site: z.enum(['main', 'shop', 'all']).default('all'), enabled: z.boolean().default(true), note: z.string().max(300).optional(),
  }, async (a) => ok(await call(t, 'POST', '/redirects', a)));
  tool('update_redirect', { title: 'Change a redirect', description: 'Change a redirect; send all fields.' }, {
    id: z.string(), from: z.string(), to: z.string(), type: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]),
    site: z.enum(['main', 'shop', 'all']), enabled: z.boolean(), note: z.string().max(300).optional(),
  }, async ({ id, ...a }) => ok(await call(t, 'PUT', `/redirects/${encodeURIComponent(id)}`, a)));
  tool('delete_redirect', { title: 'Delete a redirect', description: 'Remove a redirect. Confirm with the user first.', destructive: true }, { id: z.string() }, async (a) =>
    ok(await call(t, 'DELETE', `/redirects/${encodeURIComponent(a.id)}`)),
  );
  tool('test_redirect', { title: 'Test an address against the redirects', description: 'Which redirect(s) an address would follow and where it ends.', readOnly: true }, {
    url: z.string(), site: z.enum(SITES).optional(),
  }, async (a) => ok(await call(t, 'POST', '/redirects/test', a)));

  // --- robots.txt & sitemap ------------------------------------------------------------------
  tool('get_site_files', { title: 'robots.txt and sitemap settings', description: 'How robots.txt (generated or custom) and the sitemap (path, what it includes) are set up per site, with their public URLs.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/site-files')),
  );
  tool('update_site_files', { title: 'Change robots.txt or sitemap settings', description: 'Pass only the parts to change ({robots: {main: {mode, custom}}, sitemap: {main: {enabled, path, include, exclude, ...}}}); they are merged into the current settings. Confirm with the user first.' }, {
    changes: z.record(z.any()),
  }, async (a) => {
    const { files } = await call(t, 'GET', '/site-files');
    return ok(await call(t, 'PUT', '/site-files', deepMerge(files, a.changes)), 'Saved.');
  });
  tool('preview_robots_txt', { title: 'Preview robots.txt', description: 'The robots.txt a site serves now.', readOnly: true }, { site }, async (a) => {
    const { files } = await call(t, 'GET', '/site-files');
    return ok(await call(t, 'POST', '/site-files/robots/preview', { site: a.site, files }));
  });
  tool('preview_sitemap', { title: 'Preview the sitemap', description: 'The sitemap XML a site serves at its configured path.', readOnly: true }, { site }, async (a) => {
    const { files } = await call(t, 'GET', '/site-files');
    return ok(await call(t, 'POST', '/site-files/sitemap/preview', { site: a.site, files }));
  });

  // --- domains & DNS ---------------------------------------------------------------------------
  tool('list_domains', { title: 'Domains & DNS', description: 'Built-in domains (deploy-managed, read-only) and custom domains/subdomains added in the CMS, the DNS records each needs (A → server IP), who hosts each domain\'s DNS, whether Cloudflare is connected, and the server agent\'s Nginx/SSL status and certificates.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/domains')),
  );
  tool('check_domain_dns', { title: 'Check a domain\'s DNS', description: 'Resolve A/AAAA/CNAME on several public resolvers, compare with the server IP, check HTTPS and mail records (MX, SPF, DMARC).', readOnly: true }, {
    host: z.string().describe('e.g. print-fast.com'),
  }, async (a) => ok(await call(t, 'POST', '/domains/check', a)));
  const domainTarget = {
    site: z.enum(['main', 'shop']).default('main').describe('Website that answers on it (mode "serve")'),
    mode: z.enum(['serve', 'redirect']).default('serve').describe('"serve" the website, or 301 "redirect" every URL'),
    redirectTo: z.string().optional().describe('mode "redirect": full https:// address; the path is kept'),
    notes: z.string().optional(),
  };
  tool('add_domain', { title: 'Add a domain', description: 'Add a custom domain (e.g. example.com) that serves the main or shop website or redirects. The server agent then writes its Nginx config within a minute and issues a Let\'s Encrypt certificate once its A record points at the server (see list_domains for the record). www: true also adds www.<domain> redirecting to it.' }, {
    host: z.string().describe('e.g. example.com'), www: z.boolean().optional(), ...domainTarget,
  }, async (a) => ok(await call(t, 'POST', '/domains', { kind: 'domain', ...a })));
  tool('add_subdomain', { title: 'Add a subdomain', description: 'Add a subdomain of a listed domain (built-in apex like print-fast.com, or a custom domain), e.g. label "offers" + parent "print-fast.com" → offers.print-fast.com. It then needs an A record at the parent\'s DNS host.' }, {
    parent: z.string().describe('e.g. print-fast.com'), label: z.string().describe('e.g. offers'), ...domainTarget,
  }, async (a) => ok(await call(t, 'POST', '/domains', { kind: 'subdomain', ...a })));
  tool('update_domain', { title: 'Change a custom domain', description: 'Change which website a custom domain serves, or make it redirect. Pass every field (site, mode, redirectTo, notes). Changes live traffic within a minute: confirm with the user first.' }, {
    id: z.string().describe('Domain id from list_domains'), ...domainTarget,
  }, async ({ id, ...a }) => ok(await call(t, 'PUT', `/domains/${encodeURIComponent(id)}`, a)));
  tool('remove_domain', { title: 'Remove a custom domain', description: 'Remove a custom domain: the server agent deletes its Nginx config and certificate, and the domain stops answering. DNS records are not touched. Confirm with the user first.', destructive: true }, {
    id: z.string().describe('Domain id from list_domains'),
  }, async ({ id }) => ok(await call(t, 'DELETE', `/domains/${encodeURIComponent(id)}`)));
  tool('set_domain_a_record', { title: 'Create or update the A record (Cloudflare)', description: 'Point a domain at the server by creating/updating its A (and AAAA) record through the connected Cloudflare account. Only for domains whose DNS is on Cloudflare. Confirm with the user first: this changes live DNS.' }, {
    id: z.string().describe('Domain id from list_domains'), proxied: z.boolean().default(false), ttl: z.number().int().optional(),
  }, async ({ id, ...a }) => ok(await call(t, 'POST', `/domains/${encodeURIComponent(id)}/a-record`, a)));
  tool('list_dns_records', { title: 'DNS records (Cloudflare)', description: 'Cloudflare DNS records at or below a custom domain. Only for domains whose DNS is on the connected Cloudflare account (print-fast.com is on Fastmail, which has no API).', readOnly: true }, {
    id: z.string().describe('Domain id from list_domains'),
  }, async ({ id }) => ok(await call(t, 'GET', `/domains/${encodeURIComponent(id)}/dns-records`)));
  tool('add_dns_record', { title: 'Add a DNS record (Cloudflare)', description: 'Create an A, AAAA, CNAME, TXT or MX record under a custom domain in Cloudflare. name is relative to the domain ("@" = the domain itself, "www", "_dmarc"). Confirm with the user first: this changes live DNS.' }, {
    id: z.string().describe('Domain id from list_domains'),
    type: z.enum(['A', 'AAAA', 'CNAME', 'TXT', 'MX']),
    name: z.string().default('@'),
    content: z.string().describe('IP address, target host name or TXT text'),
    ttl: z.number().int().optional(),
    proxied: z.boolean().optional().describe('A/AAAA/CNAME only; keep false for domains this server certifies'),
    priority: z.number().int().optional().describe('MX only'),
  }, async ({ id, ...a }) => ok(await call(t, 'POST', `/domains/${encodeURIComponent(id)}/dns-records`, a)));
  tool('delete_dns_record', { title: 'Delete a DNS record (Cloudflare)', description: 'Delete a Cloudflare DNS record of a custom domain (record id from list_dns_records). Confirm with the user first: this changes live DNS.', destructive: true }, {
    id: z.string().describe('Domain id from list_domains'), recordId: z.string(),
  }, async ({ id, recordId }) => ok(await call(t, 'DELETE', `/domains/${encodeURIComponent(id)}/dns-records/${encodeURIComponent(recordId)}`)));
  tool('domain_sync_status', { title: 'Server agent & SSL status', description: 'What the server agent last reported: per custom domain Nginx and SSL status, every certificate on the server with its expiry and days left, the renew window, the SSL check schedule (last / next full check) and whether the agent is running.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/domains/status')),
  );
  tool('renew_certificate', { title: 'Renew a certificate now', description: 'Queue a forced renewal of one Let\'s Encrypt certificate (name from domain_sync_status); the server agent runs it within a minute. Let\'s Encrypt limits renewals (5 per week per set of names): confirm with the user first.' }, {
    certName: z.string().describe('e.g. print-fast-main or pf-custom-offers.print-fast.com'),
  }, async (a) => ok(await call(t, 'POST', '/domains/ssl/renew', a)));
  tool('check_certificates_now', { title: 'Run the SSL check now', description: 'Ask the server agent for a full certificate pass (certbot renew for anything inside the renew window, force-renew of anything with 5 days or less) at its next run, instead of waiting for the schedule.' }, {}, async () =>
    ok(await call(t, 'POST', '/domains/ssl/check')),
  );
  tool('set_ssl_renew_window', { title: 'SSL renewal settings', description: 'renewWindowDays (5–60, default 30): certificates renew this many days before they expire. checkEveryDays (1–7, default 3): how often the server agent runs the full certificate check. Pass both.' }, {
    renewWindowDays: z.number().int().min(5).max(60), checkEveryDays: z.number().int().min(1).max(7).default(3),
  }, async (a) => ok(await call(t, 'PUT', '/domains/ssl', a)));

  // --- site preferences ------------------------------------------------------------------------
  tool('get_preferences', { title: 'Site preferences', description: 'Language/time zone, blog reading options, RSS, upload rules, maintenance mode and security settings.', readOnly: true }, {}, async () =>
    ok(await call(t, 'GET', '/preferences')),
  );
  tool('update_preferences', { title: 'Change site preferences', description: 'Pass only the parts to change; merged into the current preferences. Turning on maintenance mode takes the websites offline for visitors: confirm with the user first.' }, {
    changes: z.record(z.any()),
  }, async (a) => {
    const { preferences } = await call(t, 'GET', '/preferences');
    return ok(await call(t, 'PUT', '/preferences', deepMerge(preferences, a.changes)), 'Saved.');
  });

  return server;
}
