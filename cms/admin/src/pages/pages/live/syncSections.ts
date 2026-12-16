// Live editor -> typed page sections (what the legacy editor edits).
//
// Every section sits in the canvas inside <div data-pf-section="<id>">. On save,
// for each wrapper in canvas order:
//   a) markup unchanged since it was rendered           -> the typed section as it was
//   b) only field values (text, image src, link href,   -> the typed section with those
//      alt) changed; the structure is otherwise the same   values written into its fields
//   c) anything else changed (elements added, removed,  -> an 'html' section holding the
//      restyled, classes changed)                          edited markup (inline styles)
// Content outside any wrapper becomes new 'html' sections at its position, removed
// wrappers drop their sections, and locked (interactive) sections pass through as-is.
//
// Pure: no GrapesJS, no React. The caller exports the canvas into CanvasEntry objects.

import type { SectionForm } from '../sections';
import { analyze, browserParse, setPath, type ParseHtml } from './markers';

export interface CanvasEntry {
  /** The wrapper's section id, or null for content outside every wrapper. */
  id: string | null;
  /** Inner markup as exported by the editor, markers kept, styles inline. */
  html: string;
  /** The same without data-pf-* markers: what an 'html' section stores. */
  cleanHtml: string;
}

export type SyncKind = 'kept' | 'updated' | 'converted' | 'added';

export interface SyncChange {
  id: string;
  kind: SyncKind;
  label: string;
  /** For 'updated': the fields that changed. */
  fields?: string[];
}

export interface SyncResult {
  sections: SectionForm[];
  changes: SyncChange[];
  /** Ids of sections that were on the page but are no longer in the canvas. */
  removed: string[];
}

const TYPE_LABELS: Record<string, string> = {
  hero: 'Hero',
  richText: 'Text',
  imageText: 'Image & text',
  cards: 'Cards',
  stats: 'Stats',
  cta: 'Call to action',
  faq: 'FAQ',
  gallery: 'Gallery',
  video: 'Video',
  html: 'Custom HTML',
};

export const sectionLabel = (s: Partial<SectionForm>): string =>
  String((s.type === 'html' ? s.label : s.heading) ?? '').trim() || TYPE_LABELS[s.type ?? ''] || 'Section';

const isBlank = (html: string) => !html.replace(/<!--[\s\S]*?-->/g, '').trim();

/** An 'html' section built from editor markup. */
export const htmlSection = (base: Partial<SectionForm> & { id: string }, html: string, label: string): SectionForm => ({
  id: base.id,
  type: 'html',
  hidden: !!base.hidden,
  background: base.background ?? 'white',
  anchor: base.anchor ?? '',
  label: label.slice(0, 160),
  html,
  locked: false,
  signature: '',
});

export interface ResolveResult {
  kind: Exclude<SyncKind, 'added'>;
  section: SectionForm;
  fields?: string[];
}

/** Apply rules a/b/c to one wrapper. `original` carries the latest base fields (hidden, background, anchor). */
export function resolveSection(entry: CanvasEntry, original: SectionForm, baseline: string | undefined, parse: ParseHtml = browserParse): ResolveResult {
  if (original.type === 'html' && original.locked) return { kind: 'kept', section: original };
  if (baseline !== undefined && entry.html === baseline) return { kind: 'kept', section: original };
  if (original.type !== 'html' && baseline !== undefined) {
    const before = analyze(baseline, parse);
    const now = analyze(entry.html, parse);
    if (before.skeleton === now.skeleton) {
      let section = original;
      const fields: string[] = [];
      for (const [path, value] of Object.entries(now.values)) {
        if (before.values[path] === value) continue;
        const next = setPath(section, path, value);
        if (next.ok) {
          section = next.value;
          fields.push(path);
        }
      }
      return { kind: fields.length ? 'updated' : 'kept', section, fields };
    }
  }
  const label = original.type === 'html' ? sectionLabel(original) : `${sectionLabel(original)} (custom)`;
  return { kind: 'converted', section: htmlSection(original, entry.cleanHtml, original.type === 'html' ? original.label || label : label) };
}

export function syncSections(input: {
  entries: CanvasEntry[];
  /** Typed sections by id as they were rendered, with the latest base fields. */
  originals: Record<string, SectionForm>;
  /** Wrapper markup (CanvasEntry.html) right after each section was rendered. */
  baselines: Record<string, string>;
  newId: () => string;
  parse?: ParseHtml;
}): SyncResult {
  const parse = input.parse ?? browserParse;
  const sections: SectionForm[] = [];
  const changes: SyncChange[] = [];
  const seen = new Set<string>();

  for (const entry of input.entries) {
    const original = entry.id ? input.originals[entry.id] : undefined;
    if (!entry.id || !original || seen.has(entry.id)) {
      // New content (or a wrapper the editor does not know): a new html section.
      if (isBlank(entry.cleanHtml)) continue;
      const id = input.newId();
      const section = htmlSection({ id }, entry.cleanHtml, 'Custom HTML');
      sections.push(section);
      changes.push({ id, kind: 'added', label: section.label ?? 'Custom HTML' });
      continue;
    }
    seen.add(entry.id);
    const res = resolveSection(entry, original, input.baselines[entry.id], parse);
    if (res.kind === 'converted' && isBlank(entry.cleanHtml)) {
      // Everything inside the section was deleted: drop it.
      continue;
    }
    sections.push(res.section);
    changes.push({ id: entry.id, kind: res.kind, label: sectionLabel(res.section), fields: res.fields });
  }
  const removed = Object.keys(input.originals).filter((id) => !seen.has(id));
  return { sections, changes, removed };
}
