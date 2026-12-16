// GrapesJS glue for the live editor: the section wrapper component type, markup
// export (inline styles, with or without data-pf-* markers) and the canvas-only CSS.

import type { Component, Editor } from 'grapesjs';
import type { SectionForm } from '../sections';
import type { CanvasEntry } from './syncSections';

export const PF_SECTION = 'pf-section';
export const SECTION_ATTR = 'data-pf-section';

const escAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The wrapper every section sits in on the canvas (never saved). */
export function wrapperHtml(id: string, section: Pick<SectionForm, 'type' | 'hidden' | 'locked'>, label: string, inner: string): string {
  const attrs = [
    `${SECTION_ATTR}="${escAttr(id)}"`,
    `data-pf-type="${section.type}"`,
    `data-pf-label="${escAttr(label)}"`,
    section.hidden ? 'data-pf-hidden="true"' : '',
    section.type === 'html' && section.locked ? 'data-pf-locked="true"' : '',
    section.type === 'video' ? 'data-pf-empty="Video: add a YouTube or Vimeo link under Settings"' : 'data-pf-empty="Empty section"',
  ].filter(Boolean);
  return `<div ${attrs.join(' ')}>${inner}</div>`;
}

export const sectionIdOf = (cmp: Component | undefined | null): string | null =>
  cmp && cmp.is(PF_SECTION) ? String(cmp.getAttributes()[SECTION_ATTR] ?? '') || null : null;

/** The top-level component (child of the body) that contains `cmp`. */
export function topLevelOf(cmp: Component | undefined | null, editor: Editor): Component | undefined {
  const root = editor.getWrapper();
  let c: Component | undefined = cmp ?? undefined;
  while (c && c.parent() && c.parent() !== root) c = c.parent();
  return c && c.parent() === root ? c : undefined;
}

export function findSection(editor: Editor, id: string): Component | undefined {
  return editor.getWrapper()?.components().models.find((c) => sectionIdOf(c) === id);
}

/** Wrapper flags: layer name, and locked (interactive) sections made read-only. */
export function applySectionFlags(cmp: Component) {
  const attrs = cmp.getAttributes();
  cmp.set({ name: String(attrs['data-pf-label'] || 'Section') });
  if (attrs['data-pf-locked']) {
    cmp.set({ droppable: false, editable: false });
    cmp.components().models.forEach((child: Component) =>
      child.onAll((c: Component) =>
        c.set({
          selectable: false,
          hoverable: false,
          highlightable: false,
          badgable: false,
          editable: false,
          draggable: false,
          droppable: false,
          removable: false,
          copyable: false,
          stylable: false,
          layerable: false,
        }),
      ),
    );
  }
}

/** GrapesJS plugin: the section wrapper type. */
export function sectionTypePlugin(editor: Editor) {
  editor.DomComponents.addType(PF_SECTION, {
    isComponent: (el: HTMLElement) => (el?.nodeType === 1 && el.hasAttribute?.(SECTION_ATTR) ? { type: PF_SECTION } : undefined),
    model: {
      defaults: {
        tagName: 'div',
        // Sections only move between sections, never into one.
        draggable: (_src: Component, target: Component) => target.is('wrapper'),
        copyable: false,
        stylable: false,
        // The wrapper is never saved: nothing to set on it.
        traits: [],
      },
      init(this: Component) {
        applySectionFlags(this);
      },
    },
  });
}

const styleString = (style: Record<string, unknown>) =>
  Object.entries(style)
    .filter(([k, v]) => !k.startsWith('__') && typeof v === 'string' && v.trim())
    .map(([k, v]) => `${k}:${String(v).trim()}`)
    .join(';');

/**
 * Markup of components. Styles set in the style manager live in #id CSS rules;
 * they are written back inline (the page sanitizer drops <style> tags) and the
 * editor's generated ids are left out. keepMarkers=false also drops data-pf-*.
 */
export function exportHtml(cmps: Component[], keepMarkers: boolean): string {
  const attributes = (cmp: Component, attrs: Record<string, unknown>) => {
    const out: Record<string, unknown> = { ...attrs };
    const own = (cmp.get('attributes') ?? {}) as Record<string, unknown>;
    if (out.id && !own.id) delete out.id;
    const style = styleString((cmp.getStyle() ?? {}) as Record<string, unknown>);
    if (style) out.style = style;
    if (!keepMarkers) for (const k of Object.keys(out)) if (k.startsWith('data-pf-')) delete out[k];
    return out;
  };
  return cmps.map((c) => c.toHTML({ attributes })).join('');
}

export const innerHtml = (wrapper: Component, keepMarkers: boolean) => exportHtml(wrapper.components().models, keepMarkers);

/** The canvas, top to bottom, for syncSections(). */
export function collectEntries(editor: Editor): CanvasEntry[] {
  const out: CanvasEntry[] = [];
  let stray: Component[] = [];
  const flush = () => {
    if (stray.length) out.push({ id: null, html: exportHtml(stray, true), cleanHtml: exportHtml(stray, false) });
    stray = [];
  };
  for (const c of editor.getWrapper()?.components().models ?? []) {
    const id = sectionIdOf(c);
    if (id) {
      flush();
      out.push({ id, html: innerHtml(c, true), cleanHtml: innerHtml(c, false) });
    } else {
      stray.push(c);
    }
  }
  flush();
  return out;
}

/** Only in the editor's iframe: reveal animated elements, badges for hidden and locked sections. */
export const CANVAS_CSS = `
body{background:#fff;color:#0f2747;}
[data-reveal]{opacity:1!important;transform:none!important;}
.animate-fade-up{animation:none!important;opacity:1!important;}
[data-pf-section]{position:relative;}
[data-pf-section]:empty{min-height:140px;display:flex;align-items:center;justify-content:center;background:repeating-linear-gradient(45deg,#f6f7f9,#f6f7f9 12px,#eceef2 12px,#eceef2 24px);}
[data-pf-section]:empty::after{content:attr(data-pf-empty);font:600 14px/1.4 Inter,system-ui,sans-serif;color:#525a70;}
[data-pf-hidden]>*{opacity:.42;filter:grayscale(.6);}
[data-pf-hidden]::before,[data-pf-locked]::before{position:absolute;top:10px;left:10px;z-index:60;padding:4px 10px;border-radius:999px;font:700 12px/1.4 Inter,system-ui,sans-serif;letter-spacing:.02em;pointer-events:none;box-shadow:0 2px 8px rgba(15,39,71,.18);}
[data-pf-hidden]::before{content:'Hidden';background:#0f2747;color:#fff;}
[data-pf-locked]::before{content:'Interactive \\2013  edit on the live site';background:#fcd34d;color:#0f2747;}
[data-pf-hidden][data-pf-locked]::before{content:'Hidden \\00b7  Interactive \\2013  edit on the live site';}
[data-pf-locked]{outline:2px dashed rgba(252,211,77,.9);outline-offset:-2px;}
`;

/** Toggled into the iframe's head by the "Show hidden sections" switch. */
export const HIDE_HIDDEN_CSS = '[data-pf-hidden]{display:none!important;}';
