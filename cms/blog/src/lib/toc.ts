// Table of contents for a post body: gives every <h2>/<h3> a stable id and
// returns the outline. Works on the CMS's sanitized HTML string, server-side.
import { slugify } from './blog';

export interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (whole, code: string) => {
    const lower = code.toLowerCase();
    if (ENTITIES[lower]) return ENTITIES[lower];
    if (lower.startsWith('#x')) return safeChar(Number.parseInt(lower.slice(2), 16), whole);
    if (lower.startsWith('#')) return safeChar(Number.parseInt(lower.slice(1), 10), whole);
    return whole;
  });

const safeChar = (cp: number, fallback: string) => {
  try {
    return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : fallback;
  } catch {
    return fallback;
  }
};

const ID_ATTR = /\sid\s*=\s*(["'])([^"']*)\1/i;
const HEADING = /<h([23])((?:\s[^>]*)?)>([\s\S]*?)<\/h\1\s*>/gi;

export function buildToc(html: string): { html: string; toc: TocItem[] } {
  if (!html) return { html: '', toc: [] };

  // Never hand out an id that something else in the body already uses.
  const used = new Set<string>();
  for (const m of html.matchAll(/\sid\s*=\s*(["'])([^"']*)\1/gi)) used.add(m[2]);

  const toc: TocItem[] = [];
  const out = html.replace(HEADING, (whole, level: string, attrs: string, inner: string) => {
    const text = decodeEntities(inner.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
    if (!text) return whole;

    const existing = ID_ATTR.exec(attrs);
    let id = existing?.[2]?.trim();
    let nextAttrs = attrs;
    if (!id) {
      const base = slugify(text).slice(0, 64).replace(/-+$/, '') || 'section';
      id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      nextAttrs = `${attrs} id="${id}"`;
    }
    toc.push({ id, text, level: level === '2' ? 2 : 3 });
    return `<h${level}${nextAttrs}>${inner}</h${level}>`;
  });

  return { html: out, toc };
}
