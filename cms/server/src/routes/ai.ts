import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { encryptSecret } from '../lib/crypto.js';
import { requireFeature } from '../lib/features.js';
import { cleanSections, pageSchema } from '../lib/pageSchema.js';
import { postSchema, resolveSlug } from '../lib/postSchema.js';
import { sanitizePostHtml } from '../lib/sanitize.js';
import { slugify } from '../lib/text.js';
import { Post } from '../models/Post.js';
import { Taxonomy } from '../models/Taxonomy.js';
import { getSettingsDoc } from '../models/Setting.js';
import { config } from '../config.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  DEFAULT_MODEL,
  generateBlog,
  generatePageEdit,
  isFrozen,
  isReady,
  keyHint,
  loadOpenAi,
  newAiSectionId,
  publicSettings,
  requireReady,
  rewriteText,
  saveOpenAi,
  testConnection,
} from '../lib/ai.js';

// ---------------------------------------------------------------------------
// /api/cms/ai — OpenAI connection settings and AI writing. Mounted behind
// requireFeature('openai'). Generation never saves anything: it returns a draft
// that the admin (or an MCP client) applies and saves through the normal
// pages / posts endpoints, with X-PF-Editor: ai so history shows it.
// ---------------------------------------------------------------------------

export const aiRouter = Router();
aiRouter.use(requireAuth);

// --- Settings ------------------------------------------------------------------------

aiRouter.get('/status', ah(async (_req, res) => {
  const { stored } = await loadOpenAi();
  res.json({ ready: isReady(stored), configured: Boolean(stored.keyEnc), model: stored.model });
}));

const settingsOnly = requirePermission('settings');

aiRouter.get('/settings', settingsOnly, ah(async (_req, res) => {
  const { stored } = await loadOpenAi();
  res.json(publicSettings(stored));
}));

const MODEL_ID = /^[A-Za-z0-9._:\-/]+$/;

aiRouter.put('/settings', settingsOnly, ah(async (req, res) => {
  const body = await validate(yup.object({
    apiKey: yup.string().trim().max(400, 'That key is too long').default('')
      .test('key', 'An OpenAI key starts with "sk-"', (v) => !v || /^sk-[\w-]{10,}$/.test(v)),
    model: yup.string().trim().max(100).default(DEFAULT_MODEL).test('model', 'Pick a valid model id', (v) => !v || MODEL_ID.test(v)),
    organization: yup.string().trim().max(100).default('').test('org', 'An organization id looks like org-…', (v) => !v || /^org-[\w-]+$/.test(v)),
    project: yup.string().trim().max(100).default('').test('proj', 'A project id looks like proj_…', (v) => !v || /^proj_[\w-]+$/.test(v)),
    baseUrl: yup.string().trim().max(300).default('').test('url', 'Use a full https:// URL', (v) => !v || /^https:\/\/[^\s]+$/i.test(v)),
    temperature: yup.number().typeError('Temperature must be a number').min(0, 'Use 0 to 2').max(2, 'Use 0 to 2').default(0.7),
  }), req.body ?? {});
  const { stored } = await loadOpenAi();
  const next = { ...stored, model: body.model || DEFAULT_MODEL, organization: body.organization, project: body.project, baseUrl: body.baseUrl, temperature: body.temperature };
  const connectionChanged =
    Boolean(body.apiKey) || next.organization !== stored.organization || next.project !== stored.project || next.baseUrl !== stored.baseUrl;
  if (body.apiKey) {
    next.keyEnc = encryptSecret(body.apiKey);
    next.keyHint = keyHint(body.apiKey);
    next.models = [];
  }
  // A new key or account, or a model the last test did not see, needs a new test.
  if (connectionChanged || (next.model !== stored.model && !stored.models.includes(next.model))) {
    next.testOk = false;
    next.testedAt = null;
    next.lastError = '';
  }
  await saveOpenAi(next);
  res.json(publicSettings(next));
}));

aiRouter.delete('/settings/key', settingsOnly, ah(async (_req, res) => {
  const { stored } = await loadOpenAi();
  const next = { ...stored, keyEnc: '', keyHint: '', testOk: false, testedAt: null, lastError: '', models: [] };
  await saveOpenAi(next);
  res.json(publicSettings(next));
}));

const testLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ai-test:${String(req.admin?._id ?? req.ip)}`,
  message: { error: 'Too many connection tests. Wait a minute and try again.' },
});

aiRouter.post('/test', settingsOnly, testLimiter, ah(async (_req, res) => {
  const { stored } = await loadOpenAi();
  const result = await testConnection(stored);
  const next = {
    ...stored,
    testOk: result.ok,
    testedAt: new Date().toISOString(),
    lastError: result.ok ? '' : result.error,
    models: result.models.length ? result.models : stored.models,
  };
  await saveOpenAi(next);
  res.json({ ok: result.ok, error: result.error || null, settings: publicSettings(next) });
}));

// --- Generation ------------------------------------------------------------------------

const genLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ai-gen:${String(req.admin?._id ?? req.ip)}`,
  message: { error: 'Too many AI requests. Wait a few minutes and try again.' },
});

const siteName = async () => (await getSettingsDoc()).general?.siteName || 'PrintFast';
const cut = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max).trim() : '');
const strList = (v: unknown, max: number) =>
  Array.isArray(v) ? [...new Set(v.map((x) => cut(x, 60)).filter(Boolean))].slice(0, max) : [];

aiRouter.post('/blog', requirePermission('blogs'), requireFeature('blog.ai'), genLimiter, ah(async (req, res) => {
  const body = await validate(yup.object({
    prompt: yup.string().trim().required('Describe the post you want').min(5, 'Say a little more about the post').max(4000, 'Keep the brief under 4000 characters'),
    tone: yup.string().trim().max(80).default(''),
    length: yup.string().oneOf(['short', 'medium', 'long'] as const).default('medium'),
    keywords: yup.array(yup.string().trim().max(80).required()).max(20, 'Use at most 20 keywords').default([]),
    existing: yup.object({ title: yup.string().max(300).default(''), content: yup.string().max(2_000_000).default('') }).nullable().default(null),
  }), req.body ?? {});
  const stored = await requireReady();
  const [categories, tags, managed] = await Promise.all([Post.distinct('categories'), Post.distinct('tags'), Taxonomy.find().select('kind name').lean()]);
  const raw = await generateBlog(stored, {
    ...body,
    keywords: body.keywords,
    existing: body.existing,
    categories: [...new Set([...managed.filter((t) => t.kind === 'category').map((t) => t.name), ...(categories as string[])])].filter(Boolean),
    tags: [...new Set([...managed.filter((t) => t.kind === 'tag').map((t) => t.name), ...(tags as string[])])].filter(Boolean),
    siteName: await siteName(),
  });

  const title = cut(raw.title, 160);
  const content = sanitizePostHtml(typeof raw.content === 'string' ? raw.content.replace(/<h1(\s[^>]*)?>/gi, '<h2>').replace(/<\/h1>/gi, '</h2>') : '');
  if (!title || !content.replace(/<[^>]*>/g, '').trim()) throw new HttpError(502, 'The model returned an empty post. Try again with a more detailed brief.');
  const draft = {
    title,
    slug: resolveSlug({ slug: slugify(cut(raw.slug, 96) || title).slice(0, 80).replace(/-+$/, ''), title }),
    excerpt: cut(raw.excerpt, 300),
    content,
    tags: strList(raw.tags, 20),
    categories: strList(raw.categories, 10),
    seoTitle: cut(raw.seoTitle, 70),
    seoDescription: cut(raw.seoDescription, 200),
  };
  // Same rules as saving a post, so the draft always saves.
  await validate(postSchema, { ...draft, status: 'draft' });
  res.json({ draft, model: stored.model });
}));

type Section = Record<string, unknown> & { id?: unknown; type?: unknown };

/** Model sections → a list that keeps locked/oversized HTML untouched and ids unique. */
function mergeSections(original: Section[], returned: unknown[]): { sections: Section[] } {
  const byId = new Map(original.map((s) => [String(s.id), s]));
  const used = new Set<string>();
  const out: Section[] = [];
  for (const item of returned) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Section;
    const id = typeof r.id === 'string' ? r.id : '';
    const old = id ? byId.get(id) : undefined;
    if (old && isFrozen(old)) {
      if (!used.has(id)) out.push(old);
      used.add(id);
      continue;
    }
    if (r.type === 'html' && !(old && old.type === 'html')) continue; // never create imported HTML
    const keepId = old && !used.has(id) && old.type === r.type;
    const next = { ...r, id: keepId ? id : newAiSectionId() } as Section;
    if (next.type === 'html') next.locked = false;
    used.add(String(next.id));
    out.push(next);
  }
  // Frozen sections the model left out go back where they were.
  original.forEach((s, i) => {
    if (isFrozen(s) && !used.has(String(s.id))) out.splice(Math.min(i, out.length), 0, s);
  });
  return { sections: out };
}

/** Validate like a page save. Returns errors as "section <id> (<type>): field: message" lines. */
async function checkPage(page: { title: string; sections: Section[]; seoTitle?: string; seoDescription?: string }) {
  try {
    const valid = await validate(pageSchema, { ...page, slug: '', site: 'main', status: 'draft' });
    return { valid, errors: [] as string[] };
  } catch (e) {
    if (!(e instanceof HttpError) || !e.details) throw e;
    const errors = Object.entries(e.details).map(([path, msg]) => {
      const m = /^sections\[(\d+)\]\.?(.*)$/.exec(path);
      if (!m) return `${path}: ${msg}`;
      const s = page.sections[Number(m[1])];
      return `section id "${String(s?.id ?? '')}" (${String(s?.type ?? '')})${m[2] ? ` field ${m[2]}` : ''}: ${msg}`;
    });
    return { valid: null, errors, details: e.details };
  }
}

/** Key-order independent JSON, so a section the model echoed back unchanged is not reported as changed. */
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v ?? null);

/** Ids of sections that are new or differ from the request (both compared after the schema's defaults). */
function changedIds(original: Section[], next: Section[]) {
  const cast = (list: Section[]) =>
    ((pageSchema.cast({ title: 'x', sections: list }, { stripUnknown: true, assert: false }) as { sections?: Section[] }).sections ?? []) as Section[];
  let before: Section[];
  try {
    before = cast(cleanSections(original, original));
  } catch {
    before = original;
  }
  const byId = new Map(before.map((s) => [String(s.id), stable(s)]));
  return next.filter((s) => byId.get(String(s.id)) !== stable(s)).map((s) => String(s.id));
}

const pageBody = yup.object({
  prompt: yup.string().trim().required('Describe what to change').min(3, 'Say a little more').max(4000, 'Keep the request under 4000 characters'),
  sectionId: yup.string().trim().max(40).default(''),
  page: yup.object({
    title: yup.string().trim().max(160).default(''),
    site: yup.string().oneOf(['main', 'shop']).default('main'),
    slug: yup.string().max(160).default(''),
    seoTitle: yup.string().max(200).default(''),
    seoDescription: yup.string().max(400).default(''),
    sections: yup.array(yup.object().required()).max(80).default([]),
  }).required('Send the current page'),
});

aiRouter.post('/page', requirePermission('pages'), requireFeature('pages.ai'), genLimiter, ah(async (req, res) => {
  const body = await validate(pageBody, req.body ?? {});
  const stored = await requireReady();
  const original = (body.page.sections ?? []) as Section[];
  const single = body.sectionId || '';
  if (single) {
    const target = original.find((s) => String(s.id) === single);
    if (!target) throw new HttpError(400, 'That section is not on this page.', { sectionId: 'Unknown section' });
    if (isFrozen(target)) throw new HttpError(400, 'This section comes from the original page and is locked; AI cannot edit it.');
  }
  const host = new URL(body.page.site === 'shop' ? config.siteOrigins.shop : config.siteOrigins.main).host;
  const input = {
    prompt: body.prompt,
    sectionId: single || undefined,
    siteName: await siteName(),
    host,
    page: { title: body.page.title, sections: original, seoTitle: body.page.seoTitle, seoDescription: body.page.seoDescription },
  };

  const build = (raw: Record<string, unknown>) => {
    if (single) {
      const sec = raw.section && typeof raw.section === 'object' ? { ...(raw.section as Section), id: single } : null;
      if (!sec) throw new HttpError(502, 'The model did not return the section. Try again.');
      const idx = original.findIndex((s) => String(s.id) === single);
      const old = original[idx];
      const next = sec.type === 'html' && old.type !== 'html' ? { ...sec, type: old.type } : sec;
      const sections = original.map((s, i) => (i === idx ? next : s));
      return {
        page: { title: body.page.title, sections, seoTitle: body.page.seoTitle, seoDescription: body.page.seoDescription },
        check: [next] as Section[],
      };
    }
    if (!Array.isArray(raw.sections)) throw new HttpError(502, 'The model did not return the page sections. Try again.');
    const { sections } = mergeSections(original, raw.sections);
    const page = {
      title: cut(raw.title, 160) || body.page.title,
      sections,
      seoTitle: typeof raw.seoTitle === 'string' ? cut(raw.seoTitle, 70) : body.page.seoTitle,
      seoDescription: typeof raw.seoDescription === 'string' ? cut(raw.seoDescription, 200) : body.page.seoDescription,
    };
    return { page, check: sections };
  };

  let raw = await generatePageEdit(stored, input);
  let built = build(raw);
  // Single-section edits validate only that section, so problems elsewhere on the page do not block it.
  let result = await checkPage({ title: built.page.title || 'Page', sections: cleanSections(built.check, original) });
  if (result.errors.length) {
    raw = await generatePageEdit(stored, input, { previous: raw, errors: result.errors });
    built = build(raw);
    result = await checkPage({ title: built.page.title || 'Page', sections: cleanSections(built.check, original) });
    if (result.errors.length) {
      throw new HttpError(422, `The AI's version did not pass the page checks: ${result.errors[0]}. Try rephrasing the request.`, { ai: result.errors.slice(0, 10).join('\n') });
    }
  }
  const validSections = (result.valid!.sections ?? []) as Section[];
  const sections = single
    ? built.page.sections.map((s) => (String(s.id) === single ? validSections[0] : s))
    : validSections;
  const summary = cut(raw.summary, 1000) || (single ? 'Section updated.' : 'Page updated.');
  res.json({
    page: { title: built.page.title, sections, seoTitle: built.page.seoTitle ?? '', seoDescription: built.page.seoDescription ?? '' },
    summary,
    changedSectionIds: changedIds(original, single ? [validSections[0]] : validSections),
    model: stored.model,
  });
}));

aiRouter.post('/rewrite', requirePermission('blogs', 'pages'), genLimiter, ah(async (req, res) => {
  const body = await validate(yup.object({
    text: yup.string().trim().max(20_000, 'The text is too long').default(''),
    instruction: yup.string().trim().required('Say how to rewrite it').max(1000),
    maxLength: yup.number().integer().min(10).max(5000).optional(),
  }), req.body ?? {});
  const stored = await requireReady();
  res.json({ text: await rewriteText(stored, body.text, body.instruction, body.maxLength), model: stored.model });
}));
