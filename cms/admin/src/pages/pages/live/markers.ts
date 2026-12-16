// Field markers in the live editor canvas.
//
// Builder sections are rendered for the editor with data-pf-* attributes
// (cms/blog/src/components/sections/Section.astro, `editor` flag):
//   data-pf-field="heading"        the element's text is the field (plain text)
//   data-pf-field="body"           the element's innerHTML is the field (rich text)
//   data-pf-field="image" on <img> the src is the field
//   data-pf-href="primaryHref"     the element's href is the field
//   data-pf-alt="imageAlt"         the element's alt is the field
// Paths may point into repeaters: "items.2.title".
//
// Pure DOM code (no GrapesJS, no React) so it can be tested on its own.

import type { SectionForm } from '../sections';

/** Parses an HTML fragment into an inert container (no image loads, no scripts). */
export type ParseHtml = (html: string) => Element;

export const browserParse: ParseHtml = (html) => new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html').body;

export const FIELD = 'data-pf-field';
export const HREF = 'data-pf-href';
export const ALT = 'data-pf-alt';

/** Fields whose value is HTML, not plain text. */
const RICH_FIELDS = new Set(['body']);
/** Plain-text fields that keep line breaks. */
const MULTILINE_FIELDS = new Set(['answer']);

const lastSegment = (path: string) => path.split('.').pop() ?? path;

/** Text of an element as a plain-text field value: <br> = line break, &nbsp; = space. */
export function textOf(el: Element, multiline = false): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('br').forEach((br) => br.replaceWith(el.ownerDocument.createTextNode('\n')));
  const raw = (clone.textContent ?? '').replace(/ /g, ' ');
  if (multiline) return raw.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').trim();
  return raw.replace(/\s+/g, ' ').trim();
}

/** Blank the text of an element in place, keeping its elements (icons etc.). */
function blankText(el: Element) {
  el.querySelectorAll('br').forEach((br) => br.remove());
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Node[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  nodes.forEach((n) => (n.nodeValue = ''));
}

export interface Analysis {
  /** The markup with every field value blanked out: equal skeletons = same structure. */
  skeleton: string;
  /** Field path -> value as shown in the markup. */
  values: Record<string, string>;
}

/** Read the field values out of a section's markup, and its structure without them. */
export function analyze(html: string, parse: ParseHtml): Analysis {
  const root = parse(html);
  const values: Record<string, string> = {};
  const fields = [...root.querySelectorAll(`[${FIELD}]`)];
  // Read every value before blanking anything: markers can nest (a link inside a text field).
  for (const el of fields) {
    const path = el.getAttribute(FIELD)!;
    if (el.tagName === 'IMG') values[path] = el.getAttribute('src') ?? '';
    else if (RICH_FIELDS.has(lastSegment(path))) values[path] = el.innerHTML.trim();
    else values[path] = textOf(el, MULTILINE_FIELDS.has(lastSegment(path)));
  }
  for (const el of root.querySelectorAll(`[${HREF}]`)) values[el.getAttribute(HREF)!] = el.getAttribute('href') ?? '';
  for (const el of root.querySelectorAll(`[${ALT}]`)) values[el.getAttribute(ALT)!] = el.getAttribute('alt') ?? '';

  for (const el of fields) {
    const path = el.getAttribute(FIELD)!;
    if (el.tagName === 'IMG') el.setAttribute('src', '');
    else if (RICH_FIELDS.has(lastSegment(path))) el.innerHTML = '';
    else blankText(el);
  }
  for (const el of root.querySelectorAll(`[${HREF}]`)) el.setAttribute('href', '');
  for (const el of root.querySelectorAll(`[${ALT}]`)) el.setAttribute('alt', '');
  return { skeleton: root.innerHTML, values };
}

/** Copy of `obj` with `path` ("items.2.title") set; false when the path does not exist. */
export function setPath<T extends object>(obj: T, path: string, value: string): { ok: boolean; value: T } {
  const parts = path.split('.');
  const out = structuredClone(obj) as Record<string, unknown>;
  let node: Record<string, unknown> | unknown[] = out;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = Array.isArray(node) ? node[Number(key)] : node[key];
    if (!next || typeof next !== 'object') return { ok: false, value: obj };
    node = next as Record<string, unknown> | unknown[];
  }
  const leaf = parts[parts.length - 1];
  if (Array.isArray(node)) {
    if (!(Number(leaf) in node)) return { ok: false, value: obj };
    node[Number(leaf)] = value;
  } else {
    node[leaf] = value;
  }
  return { ok: true, value: out as T };
}

// ---------------------------------------------------------------------------
// Fallback markers. The hero at the top of a page and the call-to-action with a
// button are drawn by the main website's own components (packages/common), which
// carry no markers; the fields are found in their markup by value instead.
// ---------------------------------------------------------------------------
const TEXT_FIELDS = ['eyebrow', 'heading', 'subheading', 'intro', 'text', 'caption'] as const;
const LINK_PAIRS: Array<[keyof SectionForm, keyof SectionForm]> = [
  ['primaryLabel', 'primaryHref'],
  ['secondaryLabel', 'secondaryHref'],
  ['ctaLabel', 'ctaHref'],
];

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const insideMarker = (el: Element) => !!el.closest(`[${FIELD}]`);

/** Add markers for the section's fields that the rendered markup does not mark yet. */
export function markFields(html: string, section: SectionForm, parse: ParseHtml): string {
  if (section.type === 'html') return html;
  const root = parse(html);
  const marked = new Set([...root.querySelectorAll(`[${FIELD}]`)].map((el) => el.getAttribute(FIELD)));
  const markedHref = new Set([...root.querySelectorAll(`[${HREF}]`)].map((el) => el.getAttribute(HREF)));

  // Buttons: an <a> with the field's link and label.
  for (const [labelKey, hrefKey] of LINK_PAIRS) {
    const label = norm(String(section[labelKey] ?? ''));
    const href = String(section[hrefKey] ?? '').trim();
    if (!label || marked.has(labelKey) || markedHref.has(hrefKey)) continue;
    const a = [...root.querySelectorAll('a')].find((el) => !el.hasAttribute(HREF) && (el.getAttribute('href') ?? '') === href && textOf(el) === label);
    if (!a) continue;
    a.setAttribute(HREF, hrefKey);
    if (!a.children.length) {
      a.setAttribute(FIELD, labelKey);
    } else {
      // Label next to an icon: wrap the label's own text node.
      const textNode = [...a.childNodes].find((n) => n.nodeType === 3 && norm(n.nodeValue ?? '') === label);
      if (textNode) {
        const raw = textNode.nodeValue ?? '';
        const span = root.ownerDocument.createElement('span');
        span.setAttribute(FIELD, labelKey);
        span.textContent = raw.trim();
        const lead = raw.match(/^\s*/)?.[0] ?? '';
        const trail = raw.match(/\s*$/)?.[0] ?? '';
        const parts: Node[] = [];
        if (lead) parts.push(root.ownerDocument.createTextNode(lead));
        parts.push(span);
        if (trail) parts.push(root.ownerDocument.createTextNode(trail));
        (textNode as ChildNode).replaceWith(...parts);
      }
    }
    marked.add(labelKey);
  }

  // Image: the <img> showing the field's URL.
  if (section.image && !marked.has('image')) {
    const img = [...root.querySelectorAll('img')].find((el) => el.getAttribute('src') === section.image && !el.hasAttribute(FIELD));
    if (img) {
      img.setAttribute(FIELD, 'image');
      if (!img.hasAttribute(ALT)) img.setAttribute(ALT, 'imageAlt');
    }
  }

  // Text: the innermost element whose whole text is the field's value.
  for (const key of TEXT_FIELDS) {
    const value = norm(String(section[key] ?? ''));
    if (!value || marked.has(key)) continue;
    const match = [...root.querySelectorAll('*')].filter(
      (el) => !insideMarker(el) && !el.closest('a') && el.tagName !== 'A' && textOf(el) === value,
    );
    // Innermost: no other match inside it.
    const el = match.find((m) => !match.some((o) => o !== m && m.contains(o)));
    if (el) {
      el.setAttribute(FIELD, key);
      marked.add(key);
    }
  }
  return root.innerHTML;
}
