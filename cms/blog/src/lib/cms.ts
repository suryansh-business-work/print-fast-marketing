// ============================================================================
// Server-side client for the PrintFast CMS public blog API (cms/API.md).
//
// Runs only during SSR. The base URL is read from process.env on every call so
// one built bundle works in every environment (dev, docker, VPS).
// ============================================================================

export interface Post {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  /** Sanitized HTML. '' in list responses. */
  content: string;
  coverImage: string | null;
  coverImageAlt: string;
  categories: string[];
  tags: string[];
  authorName: string;
  status: 'draft' | 'published';
  publishedAt: string | null;
  featured: boolean;
  seoTitle: string;
  seoDescription: string;
  readingMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface Category {
  name: string;
  slug: string;
  count: number;
}

export interface SitemapEntry {
  slug: string;
  updatedAt: string;
}

export interface PostDetail {
  post: Post;
  related: Post[];
}

export interface ListPostsQuery {
  page?: number;
  limit?: number;
  category?: string;
  tag?: string;
  search?: string;
}

/** Thrown for a 404 from the API: the page should render its not-found state. */
export class CmsNotFoundError extends Error {
  readonly status = 404;
  constructor(message = 'Not found') {
    super(message);
    this.name = 'CmsNotFoundError';
  }
}

/** Thrown when the API is unreachable, times out or answers non-2xx (other than 404). */
export class CmsUnavailableError extends Error {
  readonly status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'CmsUnavailableError';
    this.status = status;
  }
}

const TIMEOUT_MS = 5000;

const baseUrl = (): string =>
  (process.env.CMS_API_URL ?? 'http://127.0.0.1:9004').replace(/\/+$/, '');

async function request<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(`${baseUrl()}/api/cms/public${path}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new CmsUnavailableError(`CMS API unreachable (${url.pathname}): ${reason}`);
  }

  if (res.status === 404) throw new CmsNotFoundError(`Not found: ${url.pathname}`);
  if (!res.ok) {
    let message = `CMS API ${res.status} on ${url.pathname}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message += `: ${body.error}`;
    } catch {
      /* non-JSON error body */
    }
    throw new CmsUnavailableError(message, 503);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new CmsUnavailableError(`CMS API returned invalid JSON on ${url.pathname}`);
  }
}

export const listPosts = (query: ListPostsQuery = {}) =>
  request<Paginated<Post>>('/posts', {
    page: query.page,
    limit: query.limit,
    category: query.category,
    tag: query.tag,
    search: query.search,
  });

export const getPost = (slug: string) =>
  request<PostDetail>(`/posts/${encodeURIComponent(slug)}`);

export const getCategories = async (): Promise<Category[]> =>
  (await request<{ items: Category[] }>('/categories')).items ?? [];

export const getSitemap = async (): Promise<SitemapEntry[]> =>
  (await request<{ items: SitemapEntry[] }>('/sitemap')).items ?? [];

export const isNotFound = (err: unknown): err is CmsNotFoundError => err instanceof CmsNotFoundError;
