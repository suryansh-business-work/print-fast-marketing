import crypto from 'node:crypto';
import { getSettingsDoc } from '../models/Setting.js';
import { decryptSecret } from './crypto.js';
import { HttpError } from './http.js';
import { SECTION_SHAPES, SECTION_TYPES, type SectionType } from './pageSchema.js';

// ---------------------------------------------------------------------------
// OpenAI connection (Settings → OpenAI) and the chat-completion client used by
// routes/ai.ts. Plain fetch, no SDK. The key is stored AES-256-GCM encrypted on
// the settings document (field `openai`) and never sent back to the browser.
// ---------------------------------------------------------------------------

export const DEFAULT_MODEL = 'gpt-4o-mini';
export const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const AI_TIMEOUT_MS = 60_000;
export const NOT_READY_MESSAGE = 'Test the OpenAI connection in Settings → OpenAI first';

export interface OpenAiStored {
  keyEnc: string;
  keyHint: string;
  model: string;
  organization: string;
  project: string;
  baseUrl: string;
  temperature: number;
  testedAt: string | null;
  testOk: boolean;
  lastError: string;
  models: string[];
}

const EMPTY: OpenAiStored = {
  keyEnc: '',
  keyHint: '',
  model: DEFAULT_MODEL,
  organization: '',
  project: '',
  baseUrl: '',
  temperature: 0.7,
  testedAt: null,
  testOk: false,
  lastError: '',
  models: [],
};

export function readStored(raw: unknown): OpenAiStored {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<OpenAiStored>;
  return {
    keyEnc: typeof r.keyEnc === 'string' ? r.keyEnc : '',
    keyHint: typeof r.keyHint === 'string' ? r.keyHint : '',
    model: typeof r.model === 'string' && r.model ? r.model : DEFAULT_MODEL,
    organization: typeof r.organization === 'string' ? r.organization : '',
    project: typeof r.project === 'string' ? r.project : '',
    baseUrl: typeof r.baseUrl === 'string' ? r.baseUrl : '',
    temperature: typeof r.temperature === 'number' && Number.isFinite(r.temperature) ? r.temperature : EMPTY.temperature,
    testedAt: r.testedAt ? new Date(r.testedAt).toISOString() : null,
    testOk: r.testOk === true,
    lastError: typeof r.lastError === 'string' ? r.lastError : '',
    models: Array.isArray(r.models) ? r.models.filter((m): m is string => typeof m === 'string') : [],
  };
}

export async function loadOpenAi() {
  const doc = await getSettingsDoc();
  return { doc, stored: readStored(doc.get('openai')) };
}

export async function saveOpenAi(stored: OpenAiStored) {
  const doc = await getSettingsDoc();
  doc.set('openai', stored);
  doc.markModified('openai');
  await doc.save();
}

/** `sk-…abcd`: enough to recognise the key, useless to anyone else. */
export const keyHint = (key: string) => (key.length > 8 ? `${key.slice(0, 3)}…${key.slice(-4)}` : '…');

export const isReady = (s: OpenAiStored) => Boolean(s.keyEnc && s.testOk);

export const publicSettings = (s: OpenAiStored) => ({
  configured: Boolean(s.keyEnc),
  keyHint: s.keyEnc ? s.keyHint : '',
  model: s.model,
  organization: s.organization,
  project: s.project,
  baseUrl: s.baseUrl,
  temperature: s.temperature,
  testedAt: s.testedAt,
  testOk: s.testOk,
  lastError: s.lastError,
  models: s.models,
});

/** Chat models only: drops embeddings, audio, image, realtime, moderation... */
export function chatModels(ids: string[]) {
  const skip = /(embedding|whisper|tts|dall-e|image|audio|realtime|transcribe|moderation|search|instruct|davinci|babbage|computer-use|codex)/i;
  return [...new Set(ids)]
    .filter((id) => /^(gpt-|o\d|chatgpt-)/i.test(id) && !skip.test(id))
    .sort((a, b) => a.localeCompare(b));
}

/** Reasoning models (o1, o3, o4-mini, gpt-5…) reject a custom temperature. */
const fixedTemperature = (model: string) => /^(o\d|gpt-5)/i.test(model);

// --- HTTP ---------------------------------------------------------------------------

interface Conn {
  key: string;
  organization: string;
  project: string;
  baseUrl: string;
}

const connOf = (s: OpenAiStored): Conn => ({
  key: decryptSecret(s.keyEnc),
  organization: s.organization,
  project: s.project,
  baseUrl: s.baseUrl,
});

/** Turn an OpenAI error response into a sentence a site admin can act on. */
function explain(status: number, body: unknown, model?: string): string {
  const err = (body as { error?: { message?: string; code?: string; type?: string } })?.error;
  const code = err?.code ?? err?.type ?? '';
  const msg = (err?.message ?? '').slice(0, 300);
  if (status === 401) return 'OpenAI rejected the API key. Check that it is correct and has not been revoked.';
  if (status === 403) return `OpenAI refused the request${msg ? `: ${msg}` : ' (the key, organization or project has no access).'}`;
  if (code === 'insufficient_quota') return 'The OpenAI account is out of credit or over its quota. Add billing credit at platform.openai.com.';
  if (status === 429) return 'OpenAI rate limit reached. Wait a minute and try again.';
  if (code === 'model_not_found' || (status === 404 && model)) return `The model "${model ?? ''}" does not exist or this key has no access to it. Pick another model.`;
  if (code === 'context_length_exceeded') return 'This page is too long for the selected model. Try a model with a larger context, or edit one section at a time.';
  if (status >= 500) return 'OpenAI is having problems right now. Try again in a few minutes.';
  return msg ? `OpenAI error: ${msg}` : `OpenAI answered with status ${status}.`;
}

async function call(conn: Conn, path: string, init: { method: 'GET' | 'POST'; body?: unknown }, model?: string) {
  if (!conn.key) throw new HttpError(409, 'No OpenAI API key is saved. Add one in Settings → OpenAI.');
  const headers: Record<string, string> = { Authorization: `Bearer ${conn.key}`, Accept: 'application/json' };
  if (conn.organization) headers['OpenAI-Organization'] = conn.organization;
  if (conn.project) headers['OpenAI-Project'] = conn.project;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${(conn.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')}${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new HttpError(504, 'OpenAI did not answer within 60 seconds. Try again, or ask for something shorter.');
    throw new HttpError(502, 'Could not reach OpenAI. Check the server’s internet connection.');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const e = new HttpError(res.status >= 500 ? 502 : res.status === 401 || res.status === 403 ? 400 : res.status === 429 ? 429 : 400, explain(res.status, body, model));
    (e as HttpError & { openaiStatus?: number; openaiBody?: unknown }).openaiStatus = res.status;
    (e as HttpError & { openaiBody?: unknown }).openaiBody = body;
    throw e;
  }
  return body;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** One chat completion that must answer with a JSON object. Returns the parsed object. */
async function chatJson(s: OpenAiStored, messages: ChatMessage[], opts: { maxTokens?: number } = {}) {
  const conn = connOf(s);
  const body: Record<string, unknown> = {
    model: s.model,
    messages,
    response_format: { type: 'json_object' },
    max_completion_tokens: opts.maxTokens ?? 8000,
  };
  if (!fixedTemperature(s.model)) body.temperature = s.temperature;
  let out: unknown;
  try {
    out = await call(conn, '/chat/completions', { method: 'POST', body }, s.model);
  } catch (e) {
    // Older models without JSON mode: ask again without response_format.
    const raw = JSON.stringify((e as { openaiBody?: unknown }).openaiBody ?? '');
    if (!(e instanceof HttpError) || e.status !== 400 || !/response_format/i.test(raw)) throw e;
    delete body.response_format;
    out = await call(conn, '/chat/completions', { method: 'POST', body }, s.model);
  }
  const choice = (out as { choices?: Array<{ message?: { content?: string; refusal?: string }; finish_reason?: string }> })?.choices?.[0];
  if (choice?.message?.refusal) throw new HttpError(422, `The model declined: ${choice.message.refusal.slice(0, 300)}`);
  const text = choice?.message?.content ?? '';
  if (choice?.finish_reason === 'length') throw new HttpError(422, 'The answer was cut off because it was too long. Ask for something shorter, or edit one section at a time.');
  return parseJsonObject(text);
}

function parseJsonObject(text: string): Record<string, unknown> {
  const tryParse = (t: string) => {
    try {
      const v = JSON.parse(t);
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(text.trim());
  if (direct) return direct;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1];
  const braces = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  const found = (fenced && tryParse(fenced)) || (braces && tryParse(braces));
  if (found) return found;
  throw new HttpError(502, 'The model did not answer with valid JSON. Try again.');
}

// --- Connection test ----------------------------------------------------------------

/** GET /models + a tiny completion with the chosen model. Never throws: returns the outcome. */
export async function testConnection(s: OpenAiStored): Promise<{ ok: boolean; error: string; models: string[] }> {
  const conn = connOf(s);
  if (!conn.key) return { ok: false, error: 'No OpenAI API key is saved (or it can no longer be decrypted). Enter the key again.', models: [] };
  let models: string[] = [];
  try {
    const list = (await call(conn, '/models', { method: 'GET' })) as { data?: Array<{ id?: string }> };
    models = chatModels((list?.data ?? []).map((m) => String(m.id ?? '')).filter(Boolean));
  } catch (e) {
    return { ok: false, error: (e as Error).message, models: [] };
  }
  try {
    const body: Record<string, unknown> = {
      model: s.model,
      messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
      max_completion_tokens: fixedTemperature(s.model) ? 64 : 5,
    };
    await call(conn, '/chat/completions', { method: 'POST', body }, s.model);
  } catch (e) {
    return { ok: false, error: (e as Error).message, models };
  }
  return { ok: true, error: '', models };
}

/** Settings + "is it ready", or a 409 for the generation endpoints. */
export async function requireReady() {
  const { stored } = await loadOpenAi();
  if (!isReady(stored)) throw new HttpError(409, NOT_READY_MESSAGE);
  return stored;
}

// --- Blog -------------------------------------------------------------------------

export interface BlogRequest {
  prompt: string;
  tone?: string;
  length?: 'short' | 'medium' | 'long';
  keywords?: string[];
  existing?: { title?: string; content?: string } | null;
  categories?: string[];
  tags?: string[];
  siteName?: string;
}

const WORDS = { short: '400–600', medium: '800–1200', long: '1500–2200' } as const;

export async function generateBlog(s: OpenAiStored, req: BlogRequest) {
  const system = [
    `You write blog posts for ${req.siteName || 'PrintFast'}, a printing company website (print-fast.com).`,
    'Answer with ONE JSON object and nothing else, with exactly these keys:',
    '{"title": string (max 120 chars), "slug": string (lowercase-kebab-case, max 80), "excerpt": string (1–2 sentences, max 280 chars),',
    ' "content": string (HTML body), "tags": string[] (3–8), "categories": string[] (1–3),',
    ' "seoTitle": string (max 60 chars), "seoDescription": string (120–160 chars)}',
    'Rules for "content": clean semantic HTML using only <h2>, <h3>, <p>, <ul>, <ol>, <li>, <blockquote>, <strong>, <em>, <a href>.',
    'No <h1> (the title is shown separately), no inline styles, no classes, no scripts, no images, no markdown.',
    'Write original, accurate, helpful content. Do not invent statistics, prices, quotes or customer names.',
    'Prefer the existing categories and tags given when they fit; otherwise create short new ones.',
  ].join('\n');
  const user = [
    `Brief: ${req.prompt}`,
    req.tone ? `Tone: ${req.tone}` : '',
    `Length: about ${WORDS[req.length ?? 'medium']} words.`,
    req.keywords?.length ? `Work these keywords in naturally: ${req.keywords.join(', ')}` : '',
    req.categories?.length ? `Existing categories: ${req.categories.slice(0, 60).join(', ')}` : '',
    req.tags?.length ? `Existing tags: ${req.tags.slice(0, 120).join(', ')}` : '',
    req.existing?.content?.trim()
      ? `Current draft to improve or rewrite per the brief (title: ${req.existing.title ?? ''}):\n${req.existing.content.slice(0, 60_000)}`
      : req.existing?.title?.trim()
        ? `Working title: ${req.existing.title}`
        : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return chatJson(s, [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ], { maxTokens: req.length === 'long' ? 9000 : 6000 });
}

// --- Pages ------------------------------------------------------------------------

const PURPOSE: Record<SectionType, string> = {
  hero: 'Large banner at the top of a page: heading, subheading, up to two buttons, optional image.',
  richText: 'Free text. body is HTML (h2, h3, p, ul, ol, li, a, strong, em, blockquote).',
  imageText: 'Image beside text. Needs an existing image URL; do not invent image URLs.',
  cards: 'A grid of cards (services, features, products).',
  stats: 'A row of big figures with labels. Do not invent statistics; only use figures from the brief or the page.',
  cta: 'Call-to-action band with heading, text and buttons.',
  faq: 'Questions and answers.',
  gallery: 'Image grid. Needs existing image URLs; do not invent image URLs.',
  video: 'Embedded YouTube or Vimeo video. Needs a real video URL from the brief or the page.',
  html: 'Imported HTML from the original website. Never create one. Sections marked "locked": true must be returned unchanged (id and type only are enough).',
};

type Desc = {
  type: string;
  oneOf?: unknown[];
  optional?: boolean;
  tests?: Array<{ name?: string; params?: Record<string, unknown> }>;
  fields?: Record<string, Desc>;
  innerType?: Desc;
  default?: unknown;
};

function describeField(d: Desc): string {
  const parts: string[] = [];
  const tests = d.tests ?? [];
  const max = tests.find((t) => t.name === 'max')?.params?.max;
  const min = tests.find((t) => t.name === 'min')?.params?.min;
  const required = tests.some((t) => t.name === 'required') || d.optional === false;
  if (d.oneOf?.length) parts.push(d.oneOf.filter((v) => v !== undefined).map((v) => JSON.stringify(v)).join('|'));
  else if (d.type === 'array' && d.innerType?.fields) {
    const inner = Object.entries(d.innerType.fields).map(([k, v]) => `${k}: ${describeField(v)}`).join(', ');
    parts.push(`[{${inner}}]`);
  } else parts.push(d.type);
  if (min !== undefined) parts.push(`min ${min}`);
  if (max !== undefined) parts.push(d.type === 'string' ? `max ${max} chars` : `max ${max}`);
  if (required) parts.push('required');
  return parts.join(', ');
}

const BASE_KEYS = ['id', 'hidden', 'background', 'anchor'];

/** Compact, generated from lib/pageSchema.ts so it never drifts from validation. */
export const SECTION_REFERENCE = (() => {
  const lines = [
    'Every section: {"id": string, "type": string, "hidden": boolean, "background": "white"|"muted"|"navy", "anchor": "" or lowercase-kebab id, ...type fields}.',
    'Links (…Href, href): a site path like "/contact-us/" or a full https:// URL. A button needs both its label and its link, or neither.',
    'Image fields: keep existing URLs or use "" — never invent image URLs.',
  ];
  for (const type of SECTION_TYPES) {
    const d = SECTION_SHAPES[type].describe() as unknown as Desc;
    const fields = Object.entries(d.fields ?? {})
      .filter(([k]) => !BASE_KEYS.includes(k) && !(type === 'html' && ['signature'].includes(k)))
      .map(([k, v]) => `${k} (${describeField(v)})`)
      .join('; ');
    lines.push(`- ${type}: ${PURPOSE[type]} Fields: ${fields}`);
  }
  return lines.join('\n');
})();

export const newAiSectionId = () => crypto.randomBytes(4).toString('hex');

export interface PageAiInput {
  title: string;
  sections: Array<Record<string, unknown>>;
  seoTitle?: string;
  seoDescription?: string;
}

/** Big or locked HTML sections are sent as placeholders and restored afterwards. */
const PLACEHOLDER_MAX = 20_000;
export const isFrozen = (s: Record<string, unknown>) =>
  s.type === 'html' && (s.locked === true || String(s.html ?? '').length > PLACEHOLDER_MAX);

export const forModel = (s: Record<string, unknown>) =>
  isFrozen(s) ? { id: s.id, type: 'html', locked: true, label: s.label ?? '', note: 'Kept as is. Return {"id","type":"html","locked":true} to keep it here.' } : s;

export async function generatePageEdit(
  s: OpenAiStored,
  input: { prompt: string; page: PageAiInput; sectionId?: string; siteName?: string; host?: string },
  retry?: { previous: unknown; errors: string[] },
) {
  const single = Boolean(input.sectionId);
  const system = [
    `You edit pages of ${input.siteName || 'PrintFast'}'s website${input.host ? ` (${input.host})` : ''}, a printing company, in a page builder made of typed sections.`,
    'Section types and fields:',
    SECTION_REFERENCE,
    '',
    'Answer with ONE JSON object and nothing else.',
    single
      ? 'You are editing ONE section (the one whose id is given). Answer: {"section": {...the full edited section, same id...}, "summary": "one or two sentences on what you changed"}.'
      : 'Answer: {"title": string, "seoTitle": string (max 60 chars), "seoDescription": string (max 160 chars), "sections": [...every section of the page, in order...], "summary": "one to three sentences on what you changed"}.',
    'Keep the "id" of every section you keep or edit. Give new sections a new short id like "new-1". Leave out sections the user asks to remove.',
    'Only change what the request asks for; keep everything else exactly as it is. Write clear, accurate, persuasive copy; do not invent prices, statistics, testimonials or contact details.',
    'Never create sections of type "html", and never change sections marked "locked": true.',
  ].join('\n');
  const pageJson = JSON.stringify({ title: input.page.title, seoTitle: input.page.seoTitle ?? '', seoDescription: input.page.seoDescription ?? '', sections: input.page.sections.map(forModel) });
  const user = [
    `Request: ${input.prompt}`,
    single ? `Edit only the section with id "${input.sectionId}". The rest of the page is context.` : '',
    `Current page:\n${pageJson}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  if (retry) {
    messages.push({ role: 'assistant', content: JSON.stringify(retry.previous).slice(0, 100_000) });
    messages.push({
      role: 'user',
      content: `That answer failed validation:\n- ${retry.errors.slice(0, 30).join('\n- ')}\nFix these problems and answer again with the complete JSON object.`,
    });
  }
  return chatJson(s, messages, { maxTokens: single ? 4000 : 16000 });
}

/** Short inline rewrite (SEO title / description suggestions and the like). */
export async function rewriteText(s: OpenAiStored, text: string, instruction: string, maxLength?: number) {
  const out = await chatJson(s, [
    {
      role: 'system',
      content:
        'You rewrite short texts for a printing company website. Answer with ONE JSON object: {"text": string}. Plain text only, no quotes around it, no markdown.' +
        (maxLength ? ` The text must be at most ${maxLength} characters.` : ''),
    },
    { role: 'user', content: `Instruction: ${instruction}\n\nText:\n${text}` },
  ], { maxTokens: 1500 });
  let result = typeof out.text === 'string' ? out.text.trim() : '';
  if (!result) throw new HttpError(502, 'The model returned an empty text. Try again.');
  if (maxLength && result.length > maxLength) result = result.slice(0, maxLength).replace(/\s+\S*$/, '').trim() || result.slice(0, maxLength);
  return result;
}
