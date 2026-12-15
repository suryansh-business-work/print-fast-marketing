// Shared data loading for the listing pages (/blog/, /blog/category/x/, /blog/tag/x/).
import type { AstroGlobal } from 'astro';
import { getCategories, isNotFound, listPosts, type Category, type Post } from './cms';
import { PAGE_SIZE, readPage, setCache } from './blog';

export type ListingState = 'ok' | 'empty' | 'out-of-range' | 'unavailable';

export interface ListingData {
  state: ListingState;
  posts: Post[];
  featured: Post | null;
  categories: Category[];
  page: number;
  totalPages: number;
  total: number;
}

export interface ListingQuery {
  category?: string;
  tag?: string;
  search?: string;
  /** Pull the first featured post out into a large hero card (page 1 only). */
  withFeatured?: boolean;
}

/**
 * Loads posts + categories and sets the response status and Cache-Control:
 * 200/public when there is something to show, 404/no-store past the last page,
 * 503/no-store when the API is down.
 */
export async function loadListing(Astro: AstroGlobal, query: ListingQuery): Promise<ListingData> {
  const page = readPage(Astro.url);
  const [postsResult, categoriesResult] = await Promise.allSettled([
    listPosts({ page, limit: PAGE_SIZE, category: query.category, tag: query.tag, search: query.search }),
    getCategories(),
  ]);

  // Category chips are a nicety: their failure alone does not take the page down.
  const categories = categoriesResult.status === 'fulfilled' ? categoriesResult.value : [];

  if (postsResult.status === 'rejected') {
    const err = postsResult.reason;
    console.error('[blog] listing failed:', err instanceof Error ? err.message : err);
    // A 404 from the list endpoint (e.g. unknown category) is just "nothing here".
    const unavailable = !isNotFound(err);
    Astro.response.status = unavailable ? 503 : 404;
    setCache(Astro, 'no-store');
    return { state: unavailable ? 'unavailable' : 'empty', posts: [], featured: null, categories, page, totalPages: 0, total: 0 };
  }

  const { items, total } = postsResult.value;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (items.length === 0) {
    const outOfRange = total > 0 && page > totalPages;
    Astro.response.status = outOfRange ? 404 : 200;
    setCache(Astro, outOfRange ? 'no-store' : 'public');
    return { state: outOfRange ? 'out-of-range' : 'empty', posts: [], featured: null, categories, page, totalPages, total };
  }

  let posts = items;
  let featured: Post | null = null;
  if (query.withFeatured && page === 1 && !query.search) {
    featured = items.find((p) => p.featured) ?? null;
    if (featured) posts = items.filter((p) => p !== featured);
  }

  setCache(Astro, 'public');
  return { state: 'ok', posts, featured, categories, page, totalPages, total };
}
