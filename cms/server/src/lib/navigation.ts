/**
 * Header / footer menus of print-fast.com and shop.print-fast.com.
 *
 * The menus are built into the static sites. When a menu is switched on here,
 * every page the CMS serves (built-in pages, CMS pages and the blog) gets that
 * <nav> rewritten from these items. The new links are cloned from the site's
 * own first link / dropdown, so classes and markup patterns stay the site's.
 * Pages served straight by the static container (the CMS down, or a page the
 * CMS does not know) keep the built-in menu.
 */
import crypto from 'node:crypto';
import type { HTMLElement } from 'node-html-parser';
import * as yup from 'yup';
import { config } from '../config.js';
import { getSettingsDoc } from '../models/Setting.js';
import { fetchOriginal, parseHtml } from './siteShell.js';
import { escapeHtml } from './text.js';
import { SITES, type SiteKey } from './pageSchema.js';
import { blogEnabled } from './preferences.js';

export interface NavItem {
  id: string;
  label: string;
  href: string;
  newTab: boolean;
  /** Second line under the label in mega menus (kept only where the site shows one). */
  description: string;
  /** Font Awesome classes of the item's icon, where the site's menu shows icons. */
  icon: string;
  children: NavItem[];
}

export interface NavMenu {
  key: string;
  label: string;
  /** aria-label values of the <nav> elements this menu replaces (desktop + mobile for the header). */
  ariaLabels: string[];
  enabled: boolean;
  /** Column heading (footer menus). Empty keeps the site's own. */
  heading: string;
  supportsChildren: boolean;
  items: NavItem[];
  importedAt: string | null;
}

export type NavigationSettings = Record<SiteKey, { menus: NavMenu[] }>;

const MAX_ITEMS = 40;
const MAX_CHILDREN = 30;

export const newNavId = () => crypto.randomBytes(6).toString('hex');

const PRIMARY: Omit<NavMenu, 'items' | 'importedAt' | 'enabled'> = {
  key: 'primary',
  label: 'Header menu (desktop and mobile)',
  ariaLabels: ['Primary', 'Mobile primary'],
  heading: '',
  supportsChildren: true,
};

const defaultMenus = (): NavMenu[] => [
  { ...PRIMARY, enabled: false, items: [], importedAt: null },
  { key: 'footer-services', label: 'Footer: Services', ariaLabels: ['Footer services'], heading: '', supportsChildren: false, enabled: false, items: [], importedAt: null },
  { key: 'footer-company', label: 'Footer: Company', ariaLabels: ['Footer company'], heading: '', supportsChildren: false, enabled: false, items: [], importedAt: null },
  { key: 'legal', label: 'Footer: Legal links', ariaLabels: ['Legal'], heading: '', supportsChildren: false, enabled: false, items: [], importedAt: null },
];

export const NAVIGATION_DEFAULTS = (): NavigationSettings => ({ main: { menus: defaultMenus() }, shop: { menus: defaultMenus() } });

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
const HREF = /^(\/(?!\/)|https?:\/\/|mailto:|tel:|#)/i;

const itemShape = (withChildren: boolean): yup.ObjectSchema<yup.AnyObject> =>
  yup.object({
    id: yup.string().trim().max(40).default(() => newNavId()).transform((v: string) => v || newNavId()),
    label: yup.string().trim().required('Enter the link text').max(80, 'Keep the link text under 80 characters'),
    href: yup
      .string()
      .trim()
      .max(1000)
      .default('')
      .test('href', 'Use a path like /about-us/, a full https:// link, mailto: or tel:', (v) => !v || HREF.test(v)),
    newTab: yup.boolean().default(false),
    description: yup.string().trim().max(200, 'Keep the description under 200 characters').default(''),
    icon: yup
      .string()
      .trim()
      .max(80)
      .default('')
      .test('icon', 'Use Font Awesome classes like "fa-solid fa-globe"', (v) => !v || /^[a-z0-9 -]+$/i.test(v)),
    children: withChildren
      ? yup.array(itemShape(false)).max(MAX_CHILDREN, `Up to ${MAX_CHILDREN} sub-items`).default([])
      : yup.array().max(0).default([]),
  }).test('link', 'Enter where the link goes', function (v) {
    if (!v) return true;
    const kids = (v.children as unknown[] | undefined)?.length ?? 0;
    if (!v.href && !kids) return this.createError({ path: `${this.path ? `${this.path}.` : ''}href`, message: 'Enter where the link goes' });
    return true;
  });

export const menuSchema = yup.object({
  key: yup.string().trim().required().max(60).matches(/^[a-z0-9-]+$/),
  label: yup.string().trim().required().max(80),
  ariaLabels: yup.array(yup.string().trim().required().max(80)).min(1).max(4).required(),
  enabled: yup.boolean().default(false),
  heading: yup.string().trim().max(80).default(''),
  supportsChildren: yup.boolean().default(false),
  items: yup.array(itemShape(true)).max(MAX_ITEMS, `Up to ${MAX_ITEMS} links per menu`).default([]),
  importedAt: yup.string().nullable().default(null),
});

export const siteMenusSchema = yup.object({
  menus: yup.array(menuSchema).max(12).required(),
});

// ---------------------------------------------------------------------------
// State (held in memory: every served page needs it)
// ---------------------------------------------------------------------------
let current: NavigationSettings = NAVIGATION_DEFAULTS();
const listeners: Array<() => void> = [];
/** Called after a save, so rendered-page caches can be dropped. */
export const onNavigationChange = (fn: () => void) => listeners.push(fn);

function normalize(stored: unknown): NavigationSettings {
  const out = NAVIGATION_DEFAULTS();
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Record<string, { menus?: unknown }>;
  for (const site of SITES) {
    const menus = Array.isArray(raw[site]?.menus) ? (raw[site]!.menus as NavMenu[]) : null;
    if (!menus) continue;
    try {
      out[site] = siteMenusSchema.cast({ menus }, { stripUnknown: true }) as { menus: NavMenu[] };
    } catch {
      /* keep defaults for a corrupt site entry */
    }
  }
  return out;
}

export async function loadNavigation() {
  const doc = await getSettingsDoc();
  current = normalize(doc.navigation);
  return current;
}

export const navigationNow = () => current;

/** True when at least one menu of the site is switched on and has links. */
export const navigationActive = (site: SiteKey) => current[site]?.menus.some((m) => m.enabled && m.items.length > 0) ?? false;

export async function saveSiteNavigation(site: SiteKey, menus: NavMenu[]) {
  const doc = await getSettingsDoc();
  const next = normalize(doc.navigation);
  next[site] = { menus };
  doc.set('navigation', next);
  doc.markModified('navigation');
  await doc.save();
  current = next;
  for (const fn of listeners) fn();
  return current;
}

export function startNavigation() {
  const tick = () => loadNavigation().catch((err) => console.warn('[cms] navigation refresh failed:', err?.message ?? err));
  void tick();
  // Picks up changes made by another process; saves here apply at once.
  setInterval(tick, 60_000).unref();
}

// ---------------------------------------------------------------------------
// Reading the live menus (import)
// ---------------------------------------------------------------------------
const cleanText = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Text of a link without screen-reader-only extras such as "(opens in a new tab)". */
function textOf(el: HTMLElement) {
  const copy = parseHtml(el.toString()).querySelector('*');
  if (!copy) return cleanText(el.text);
  copy.querySelectorAll('.sr-only').forEach((n) => n.remove());
  return cleanText(copy.text);
}

const elementKids = (el: HTMLElement) => el.childNodes.filter((n): n is HTMLElement => n.nodeType === 1);
const tagOf = (el: HTMLElement) => el.rawTagName?.toLowerCase() ?? '';

/** Elements inside `el` holding visible text directly (link title, description), in document order. */
function textLeaves(el: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const walk = (node: HTMLElement) => {
    for (const kid of elementKids(node)) {
      if (['i', 'svg', 'img'].includes(tagOf(kid)) || kid.classList.contains('sr-only')) continue;
      const hasTextKids = elementKids(kid).some((k) => cleanText(k.text) && !['i', 'svg'].includes(tagOf(k)) && !k.classList.contains('sr-only'));
      if (hasTextKids) walk(kid);
      else if (cleanText(kid.text)) out.push(kid);
    }
  };
  walk(el);
  return out;
}

/** A wrapper inside the link that only holds an icon (the mega menu's icon tile). */
const iconWrapperOf = (a: HTMLElement) =>
  elementKids(a).find((k) => !['i', 'svg'].includes(tagOf(k)) && !cleanText(k.text) && !!k.querySelector('i, svg')) ?? null;

function linkToItem(a: HTMLElement): NavItem {
  const leaves = textLeaves(a);
  const label = leaves.length ? cleanText(leaves[0].text) : textOf(a);
  const description = leaves.length > 1 ? cleanText(leaves[1].text) : '';
  const icon = iconWrapperOf(a)?.querySelector('i')?.getAttribute('class')?.trim() ?? '';
  return {
    id: newNavId(),
    label: label.slice(0, 80),
    href: a.getAttribute('href') ?? '',
    newTab: a.getAttribute('target') === '_blank',
    description: description.slice(0, 200),
    icon,
    children: [],
  };
}

const isDropdown = (el: HTMLElement) =>
  el.hasAttribute('data-mega') || tagOf(el) === 'details' || (!!el.querySelector('button, summary') && el.querySelectorAll('a').length > 0);

/** The element holding the menu's entries, and the entries (links, list items, dropdowns). */
function entriesOf(nav: HTMLElement): { container: HTMLElement; entries: HTMLElement[] } {
  const kids = elementKids(nav);
  const list = kids.find((k) => ['ul', 'ol'].includes(tagOf(k)));
  if (list) return { container: list, entries: elementKids(list).filter((k) => tagOf(k) === 'li') };
  const direct = kids.filter((k) => tagOf(k) === 'a' || isDropdown(k));
  if (direct.length) return { container: nav, entries: direct };
  // Links wrapped in one div: use the wrapper.
  const first = nav.querySelector('a');
  const parent = (first?.parentNode as HTMLElement | null) ?? nav;
  return { container: parent, entries: elementKids(parent).filter((k) => tagOf(k) === 'a' || isDropdown(k)) };
}

/** The child links of a dropdown: those styled like its first link (CTAs in the panel are kept). */
function dropdownLinks(drop: HTMLElement): HTMLElement[] {
  const links = drop.querySelectorAll('a');
  if (!links.length) return [];
  const cls = links[0].getAttribute('class') ?? '';
  return links.filter((a) => (a.getAttribute('class') ?? '') === cls);
}

function entryToItem(entry: HTMLElement): NavItem | null {
  if (isDropdown(entry) && tagOf(entry) !== 'a') {
    const toggle = entry.querySelector('button, summary');
    const label = toggle ? (textLeaves(toggle)[0] ? cleanText(textLeaves(toggle)[0].text) : textOf(toggle)) : '';
    if (!label) return null;
    return { id: newNavId(), label: label.slice(0, 80), href: '', newTab: false, description: '', icon: '', children: dropdownLinks(entry).map(linkToItem).slice(0, MAX_CHILDREN) };
  }
  const a = tagOf(entry) === 'a' ? entry : entry.querySelector('a');
  return a ? linkToItem(a) : null;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'menu';

/** The menus of the live site's home page, as editable menus (nothing is saved). */
export async function importLiveMenus(site: SiteKey): Promise<{ menus: NavMenu[]; found: string[] }> {
  const html = await fetchOriginal(site, '/', true);
  if (!html) throw new Error(`Could not load ${config.siteOrigins[site]}/ to read its menus.`);
  const root = parseHtml(html);
  const navs = root.querySelectorAll('nav[aria-label]');
  const found = navs.map((n) => n.getAttribute('aria-label') ?? '');
  const now = new Date().toISOString();
  const menus: NavMenu[] = [];
  const primary = navs.find((n) => n.getAttribute('aria-label') === 'Primary');
  if (primary) {
    const items = entriesOf(primary).entries.map(entryToItem).filter((i): i is NavItem => !!i).slice(0, MAX_ITEMS);
    menus.push({ ...PRIMARY, enabled: false, items, importedAt: now });
  }
  for (const nav of navs) {
    const aria = nav.getAttribute('aria-label') ?? '';
    if (!aria || aria === 'Primary' || aria === 'Mobile primary') continue;
    if (menus.some((m) => m.ariaLabels.includes(aria))) continue;
    const items = entriesOf(nav).entries.map(entryToItem).filter((i): i is NavItem => !!i).map((i) => ({ ...i, children: [] })).slice(0, MAX_ITEMS);
    if (!items.length) continue;
    const heading = nav.querySelector('h2, h3, h4');
    const known = defaultMenus().find((m) => m.ariaLabels.includes(aria));
    menus.push({
      key: known?.key ?? slug(aria),
      label: known?.label ?? aria,
      ariaLabels: [aria],
      enabled: false,
      heading: heading ? cleanText(heading.text).slice(0, 80) : '',
      supportsChildren: false,
      items,
      importedAt: now,
    });
  }
  return { menus, found };
}

// ---------------------------------------------------------------------------
// Rewriting menus in served pages
// ---------------------------------------------------------------------------
const pathOf = (href: string, site: SiteKey) => {
  try {
    const u = new URL(href, `${config.siteOrigins[site]}/`);
    if (u.origin !== new URL(config.siteOrigins[site]).origin) return null;
    return u.pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }
};

/** A link to the blog (/blog, /blog/…), on this site or on print-fast.com. */
export function isBlogHref(href: string, site: SiteKey): boolean {
  try {
    const u = new URL(href, `${config.siteOrigins[site]}/`);
    const origin = u.origin;
    if (origin !== new URL(config.siteOrigins.main).origin && origin !== new URL(config.siteOrigins[site]).origin) return false;
    return /^\/blog(\/|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Menu items without links to the blog (a dropdown left with nothing to show goes too). */
function withoutBlog(items: NavItem[], site: SiteKey): NavItem[] {
  return items
    .map((i) => ({ ...i, children: withoutBlog(i.children, site) }))
    .filter((i) => (i.href ? !isBlogHref(i.href, site) : i.children.length > 0));
}

/** Blog switched off: remove its links from every <nav> the CMS does not manage. */
function stripBlogLinks(root: HTMLElement, site: SiteKey): boolean {
  let changed = false;
  for (const nav of root.querySelectorAll('nav')) {
    for (const a of nav.querySelectorAll('a')) {
      if (!isBlogHref(a.getAttribute('href') ?? '', site)) continue;
      const li = a.parentNode as HTMLElement | null;
      if (li && tagOf(li) === 'li' && elementKids(li).length === 1) li.remove();
      else a.remove();
      changed = true;
    }
  }
  return changed;
}

const cloneEl = (el: HTMLElement) => parseHtml(el.toString()).querySelector('*') as HTMLElement;

function fillLink(a: HTMLElement, item: NavItem, opts: { activeClass?: string; inactiveClass?: string; active?: boolean }) {
  a.setAttribute('href', item.href || '#');
  a.removeAttribute('aria-current');
  if (item.newTab) {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  } else {
    a.removeAttribute('target');
    a.removeAttribute('rel');
  }
  a.querySelectorAll('.sr-only').forEach((n) => n.remove());

  // Icon tile: the item's own icon, or none.
  const wrapper = iconWrapperOf(a);
  if (wrapper) {
    const icon = wrapper.querySelector('i');
    if (item.icon && icon) icon.setAttribute('class', item.icon);
    else wrapper.remove();
  }

  const leaves = textLeaves(a);
  if (leaves.length) {
    leaves[0].set_content(escapeHtml(item.label));
    if (leaves[1]) {
      if (item.description) leaves[1].set_content(escapeHtml(item.description));
      else leaves[1].remove();
    }
  } else {
    // Plain text link (icons, if any, keep their place after the text).
    const icons = elementKids(a).map((k) => k.toString()).join('');
    a.set_content(` ${escapeHtml(item.label)} ${icons}`);
  }
  if (item.newTab) a.insertAdjacentHTML('beforeend', '<span class="sr-only"> (opens in a new tab)</span>');
  // Mark the current page only where the site itself does (it styles the active link differently).
  if (opts.active && opts.activeClass) {
    a.setAttribute('aria-current', 'page');
    if ((a.getAttribute('class') ?? '') === opts.inactiveClass) a.setAttribute('class', opts.activeClass);
  } else if (opts.inactiveClass !== undefined && opts.activeClass && (a.getAttribute('class') ?? '') === opts.activeClass) {
    a.setAttribute('class', opts.inactiveClass);
  }
}

function setToggleLabel(toggle: HTMLElement, label: string) {
  const leaves = textLeaves(toggle);
  if (leaves.length) leaves[0].set_content(escapeHtml(label));
  else {
    const icons = elementKids(toggle).map((k) => k.toString()).join('');
    toggle.set_content(` ${escapeHtml(label)} ${icons}`);
  }
}

function rewriteNav(nav: HTMLElement, menu: NavMenu, site: SiteKey, currentPath: string) {
  const { entries } = entriesOf(nav);
  if (!entries.length) return;
  const linkEntries = entries.filter((e) => !isDropdown(e) || tagOf(e) === 'a');
  const dropTemplate = entries.find((e) => isDropdown(e) && tagOf(e) !== 'a') ?? null;
  // Prefer an entry without the "current page" styling as the template.
  const classCount = new Map<string, number>();
  const anchors = linkEntries.map((e) => (tagOf(e) === 'a' ? e : e.querySelector('a'))).filter((a): a is HTMLElement => !!a);
  for (const a of anchors) classCount.set(a.getAttribute('class') ?? '', (classCount.get(a.getAttribute('class') ?? '') ?? 0) + 1);
  const inactiveClass = [...classCount].sort((x, y) => y[1] - x[1])[0]?.[0];
  const activeClass = [...classCount.keys()].find((c) => c !== inactiveClass);
  const linkTemplate =
    linkEntries.find((e) => ((tagOf(e) === 'a' ? e : e.querySelector('a'))?.getAttribute('class') ?? '') === inactiveClass) ?? linkEntries[0] ?? null;
  if (!linkTemplate && !dropTemplate) return;

  const here = currentPath.replace(/\/+$/, '') || '/';
  const html: string[] = [];
  for (const item of blogEnabled() ? menu.items : withoutBlog(menu.items, site)) {
    if (item.children.length && dropTemplate && menu.supportsChildren) {
      const drop = cloneEl(dropTemplate);
      const toggle = drop.querySelector('button, summary');
      if (toggle) setToggleLabel(toggle, item.label);
      const kids = dropdownLinks(drop);
      if (kids.length) {
        const tpl = kids[0].toString();
        const rendered = item.children.map((c) => {
          const a = parseHtml(tpl).querySelector('a') as HTMLElement;
          fillLink(a, c, { active: pathOf(c.href, site) === here });
          return a.toString();
        });
        kids[0].replaceWith(rendered.join(' '));
        kids.slice(1).forEach((k) => k.remove());
      }
      html.push(drop.toString());
      continue;
    }
    const tplEntry = linkTemplate ?? null;
    if (!tplEntry) continue;
    const entry = cloneEl(tplEntry);
    const a = tagOf(entry) === 'a' ? entry : entry.querySelector('a');
    if (!a) continue;
    fillLink(a, item, { activeClass, inactiveClass, active: !!item.href && pathOf(item.href, site) === here });
    html.push(entry.toString());
  }

  if (menu.heading) {
    const h = nav.querySelector('h2, h3, h4');
    if (h) h.set_content(escapeHtml(menu.heading));
  }
  entries[0].replaceWith(html.join(' '));
  entries.slice(1).forEach((e) => e.remove());
}

/** Rewrite the switched-on menus of `site` in a full HTML document. */
export function applyNavigation(html: string, site: SiteKey, currentPath: string): string {
  const menus = current[site]?.menus.filter((m) => m.enabled && m.items.length) ?? [];
  const blogOff = !blogEnabled();
  if ((!menus.length && !blogOff) || !html.includes('<nav')) return html;
  try {
    const root = parseHtml(html);
    let touched = false;
    for (const menu of menus) {
      for (const aria of menu.ariaLabels) {
        for (const nav of root.querySelectorAll(`nav[aria-label="${aria.replace(/"/g, '\\"')}"]`)) {
          rewriteNav(nav, menu, site, currentPath);
          touched = true;
        }
      }
    }
    if (blogOff && stripBlogLinks(root, site)) touched = true;
    if (!touched) return html;
    const out = root.toString();
    return /^\s*<!doctype/i.test(out) ? out : `<!DOCTYPE html>\n${out}`;
  } catch (err) {
    console.warn('[cms] navigation rewrite failed:', err instanceof Error ? err.message : err);
    return html;
  }
}

/** Preview: the live home page's menus with these (unsaved) menus applied, as HTML snippets. */
export async function previewMenus(site: SiteKey, menus: NavMenu[]) {
  const html = await fetchOriginal(site, '/');
  if (!html) return [];
  const saved = current;
  try {
    current = { ...current, [site]: { menus: menus.map((m) => ({ ...m, enabled: true })) } };
    const root = parseHtml(applyNavigation(html, site, '/'));
    return menus.flatMap((m) =>
      m.ariaLabels.map((aria) => ({ menu: m.key, ariaLabel: aria, html: root.querySelector(`nav[aria-label="${aria}"]`)?.toString() ?? null })),
    );
  } finally {
    current = saved;
  }
}
