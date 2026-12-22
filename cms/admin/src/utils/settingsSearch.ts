import { SETTINGS_SECTIONS, TAB_META, type TabMeta } from '../pages/settings/settingsMeta';
import type { Permission } from '../types';

export interface SettingsHit {
  key: string;
  tab: string;
  section?: string;
  title: string;
  /** "Settings › Blog" */
  trail: string;
  score: number;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Every word of the query must appear somewhere; a hit in the title ranks above a hit in the keywords. */
function scoreOf(words: string[], title: string, extra: string): number {
  const t = norm(title);
  const e = norm(extra);
  let score = 0;
  for (const w of words) {
    if (t.startsWith(w)) score += 6;
    else if (t.split(' ').some((x) => x.startsWith(w))) score += 4;
    else if (t.includes(w)) score += 3;
    else if (e.includes(w)) score += 1;
    else return 0;
  }
  return score;
}

export interface SettingsSearchContext {
  can: (p: Permission) => boolean;
  on: (feature: string) => boolean;
  /** Include the hidden Advanced tab. */
  advanced?: boolean;
}

const visible = (t: TabMeta, ctx: SettingsSearchContext) =>
  (!t.perm || ctx.can(t.perm)) && (!t.feature || ctx.on(t.feature)) && (!t.hidden || ctx.advanced);

/** Searches the Settings tabs and the sections inside them the signed-in admin can open. */
export function searchSettings(query: string, ctx: SettingsSearchContext, limit = 8): SettingsHit[] {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const tabs = new Map(TAB_META.filter((t) => visible(t, ctx)).map((t) => [t.key, t]));
  const hits: SettingsHit[] = [];
  for (const t of tabs.values()) {
    const score = scoreOf(words, t.title ?? t.label, `${t.label} ${t.subtitle ?? ''} ${t.keywords ?? ''}`);
    if (score) hits.push({ key: t.key, tab: t.key, title: t.label, trail: 'Settings', score: score + 2 });
  }
  for (const s of SETTINGS_SECTIONS) {
    const tab = tabs.get(s.tab);
    if (!tab) continue;
    const score = scoreOf(words, s.title, `${s.keywords ?? ''} ${tab.label}`);
    if (score) hits.push({ key: `${s.tab}#${s.section}`, tab: s.tab, section: s.section, title: s.title, trail: `Settings › ${tab.label}`, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Where to send the browser for a hit. */
export const settingsPath = (h: Pick<SettingsHit, 'tab' | 'section'>, advanced = false) =>
  `/settings/${h.tab}${advanced ? '?af=1' : ''}${h.section ? `#${h.section}` : ''}`;
