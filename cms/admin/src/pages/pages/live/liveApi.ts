import { api } from '../../../api/client';
import type { SectionForm } from '../sections';
import { sectionToInput } from '../sections';

// Live editor endpoints (cms/server/src/routes/pages.ts, "Live editor canvas").

export interface CanvasSectionDto {
  id: string;
  type: SectionForm['type'];
  hidden: boolean;
  locked: boolean;
  label: string;
  /** Rendered markup; builder sections carry data-pf-* field markers. */
  html: string;
}

export interface CanvasPayload {
  /** Stylesheet <link>/<style> tags with absolute URLs. */
  head: string;
  /** Classes of the site's <html> and <body>, e.g. the theme's font and colour utilities. */
  htmlClass?: string;
  bodyClass?: string;
  sections: CanvasSectionDto[];
}

export const fetchCanvas = (pageId: string) => api.get<CanvasPayload>(`/pages/${encodeURIComponent(pageId)}/canvas`);

/** Render unsaved sections. firstHeroId: the hero drawn as the page's big top hero (null = none). */
export const renderSections = (pageId: string, sections: SectionForm[], firstHeroId: string | null) =>
  api.post<CanvasPayload>(`/pages/${encodeURIComponent(pageId)}/canvas/render`, { sections: sections.map(sectionToInput), firstHeroId });

/** Stylesheet URLs and inline <style> blocks out of the canvas head. */
export function splitHead(head: string): { hrefs: string[]; css: string } {
  const hrefs = [...head.matchAll(/<link[^>]+href="([^"]+)"[^>]*>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const css = [...head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  return { hrefs, css };
}
