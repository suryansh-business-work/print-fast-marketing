// Shared data loading for the listing pages (home, category, tag, author,
// archive, search): one page of posts plus the sidebar's taxonomy data.
import type { AstroGlobal } from 'astro';
import {
  getArchive,
  getAuthors,
  getCategories,
  getTags,
  isNotFound,
  listPosts,
  type ArchiveMonth,
  type AuthorWithCount,
  type Category,
  type ListPostsQuery,
  type Post,
  type Tag,
} from './cms';
import { pageSize, readPage, setCache } from './blog';

export type ListingState = 'ok' | 'empty' | 'out-of-range' | 'unavailable';

export interface SidebarData {
  categories: Category[];
  tags: Tag[];
  authors: AuthorWithCount[];
  archive: ArchiveMonth[];
}

export interface ListingData {
  state: ListingState;
  /** Posts for the grid (page 1 of the home page: without the ones in `lead`). */
  posts: Post[];
  /** Page 1 of the home page only: the first posts of the feed, shown large. */
  lead: Post[];
  categories: Category[];
  sidebar: SidebarData | null;
  page: number;
  totalPages: number;
  total: number;
}

export type ListingQuery = Pick<ListPostsQuery, 'category' | 'tag' | 'search' | 'author' | 'year' | 'month'> & {
  /**
   * Pull this many posts off the top of page 1 into `lead`. The API sorts
   * featured posts first and then by date, so these are the featured posts,
   * topped up with the newest ones: they never repeat in the grid or on page 2.
   */
  leadCount?: number;
  /** Also load tags, authors and archive months for the sidebar. */
  withSidebar?: boolean;
};

const settled = <T>(r: PromiseSettledResult<T>, fallback: T): T => (r.status === 'fulfilled' ? r.value : fallback);

/** Sidebar data, best effort: any part that fails is simply left out. */
export async function loadSidebar(categories?: Category[]): Promise<SidebarData> {
  const [cats, tags, authors, archive] = await Promise.allSettled([
    categories ? Promise.resolve(categories) : getCategories(),
    getTags(),
    getAuthors(),
    getArchive(),
  ]);
  return {
    categories: settled(cats, []),
    tags: settled(tags, []),
    authors: settled(authors, []),
    archive: settled(archive, []),
  };
}

/**
 * Loads posts + categories (+ sidebar) and sets the response status and Cache-Control:
 * 200/public when there is something to show, 404/no-store past the last page,
 * 503/no-store when the API is down.
 */
export async function loadListing(Astro: AstroGlobal, query: ListingQuery): Promise<ListingData> {
  const page = readPage(Astro.url);
  const { leadCount = 0, withSidebar = false, ...filters } = query;
  const [postsResult, categoriesResult] = await Promise.allSettled([
    listPosts({ ...filters, page, limit: pageSize() }),
    getCategories(),
  ]);

  // Category chips are a nicety: their failure alone does not take the page down.
  const categories = settled(categoriesResult, []);
  const sidebar = withSidebar ? await loadSidebar(categoriesResult.status === 'fulfilled' ? categories : undefined) : null;
  const base = { lead: [] as Post[], categories, sidebar, page };

  if (postsResult.status === 'rejected') {
    const err = postsResult.reason;
    console.error('[blog] listing failed:', err instanceof Error ? err.message : err);
    // A 404 from the list endpoint (e.g. unknown category) is just "nothing here".
    const unavailable = !isNotFound(err);
    Astro.response.status = unavailable ? 503 : 404;
    setCache(Astro, 'no-store');
    return { ...base, state: unavailable ? 'unavailable' : 'empty', posts: [], totalPages: 0, total: 0 };
  }

  const { items, total } = postsResult.value;
  const totalPages = Math.max(1, Math.ceil(total / pageSize()));

  if (items.length === 0) {
    const outOfRange = total > 0 && page > totalPages;
    Astro.response.status = outOfRange ? 404 : 200;
    setCache(Astro, outOfRange ? 'no-store' : 'public');
    return { ...base, state: outOfRange ? 'out-of-range' : 'empty', posts: [], totalPages, total };
  }

  // With only a handful of posts, feature just the first so the grid isn't empty.
  const take = page !== 1 || leadCount <= 0 ? 0 : items.length > leadCount + 2 ? leadCount : Math.min(1, items.length);
  setCache(Astro, 'public');
  return { ...base, state: 'ok', lead: items.slice(0, take), posts: items.slice(take), totalPages, total };
}

/** An empty 404 listing, for URLs that are invalid before any API call (bad archive dates). */
export function notFoundListing(Astro: AstroGlobal): ListingData {
  Astro.response.status = 404;
  setCache(Astro, 'no-store');
  return { state: 'empty', posts: [], lead: [], categories: [], sidebar: null, page: 1, totalPages: 0, total: 0 };
}

/** Parse an archive year ("2026") or month ("03"/"3"); null when out of range. */
export function parseArchiveYear(raw: string | undefined): number | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null;
  const y = Number(raw);
  return y >= 2000 && y <= 2100 ? y : null;
}

export function parseArchiveMonth(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,2}$/.test(raw)) return null;
  const m = Number(raw);
  return m >= 1 && m <= 12 ? m : null;
}
