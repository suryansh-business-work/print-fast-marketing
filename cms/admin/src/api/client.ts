// Small typed fetch wrapper for the CMS API (cms/API.md).

export const API_BASE = '/api/cms';

export class ApiError extends Error {
  status: number;
  details?: Record<string, string>;
  /** The parsed JSON error body, for endpoints that send more than {error, details}. */
  body?: Record<string, unknown>;

  constructor(status: number, message: string, details?: Record<string, string>, body?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    this.body = body;
  }
}

type Query = Record<string, string | number | boolean | null | undefined | string[]>;

let unauthorizedHandler: (() => void) | null = null;

/** Registered by the AuthProvider: called on any 401 outside the auth endpoints. */
export function onUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function buildUrl(path: string, query?: Query): string {
  const url = `${API_BASE}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function toApiError(res: Response): Promise<ApiError> {
  let message = res.statusText || `Request failed (${res.status})`;
  let details: Record<string, string> | undefined;
  let raw: Record<string, unknown> | undefined;
  try {
    const body = (await res.json()) as { error?: string; details?: Record<string, string> };
    raw = body as Record<string, unknown>;
    if (body?.error) message = body.error;
    if (body?.details && typeof body.details === 'object') details = body.details;
  } catch {
    // not JSON
  }
  return new ApiError(res.status, message, details, raw);
}

// Auth endpoints answer 401 for bad credentials; those must not log the user out.
const AUTH_PATHS_NO_REDIRECT = ['/auth/login', '/auth/me', '/auth/change-password', '/auth/accept-invite', '/auth/reset-password'];

async function send(path: string, init: RequestInit, query?: Query): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), { credentials: 'include', ...init });
  } catch {
    throw new ApiError(0, 'Network error: could not reach the server.');
  }
  if (!res.ok) {
    if (res.status === 401 && !AUTH_PATHS_NO_REDIRECT.includes(path)) unauthorizedHandler?.();
    throw await toApiError(res);
  }
  return res;
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) return (await res.json()) as T;
  return undefined as T;
}

type Headers = Record<string, string>;

function json<T>(method: string, path: string, body?: unknown, query?: Query, headers?: Headers): Promise<T> {
  const init: RequestInit = { method, headers: { Accept: 'application/json', ...headers } };
  if (body !== undefined) {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  return send(path, init, query).then((res) => parse<T>(res));
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : fallback;
}

export const api = {
  // headers: e.g. { 'X-PF-Editor': 'live' } (revision history) or { 'X-PF-Advanced': token } (Settings → Advanced).
  get: <T>(path: string, query?: Query, headers?: Headers) => json<T>('GET', path, undefined, query, headers),
  post: <T>(path: string, body?: unknown, headers?: Headers) => json<T>('POST', path, body, undefined, headers),
  put: <T>(path: string, body?: unknown, headers?: Headers) => json<T>('PUT', path, body, undefined, headers),
  patch: <T>(path: string, body?: unknown, headers?: Headers) => json<T>('PATCH', path, body, undefined, headers),
  del: <T = void>(path: string, headers?: Headers) => json<T>('DELETE', path, undefined, undefined, headers),

  /** Multipart upload. `form` is sent as-is (browser sets the boundary). */
  upload: <T>(path: string, form: FormData) =>
    send(path, { method: 'POST', body: form, headers: { Accept: 'application/json' } }).then((res) => parse<T>(res)),

  /** Upload a single file under the field name `file`. */
  uploadFile: <T>(path: string, file: File, extra?: Record<string, string>) => {
    const form = new FormData();
    form.append('file', file);
    for (const [k, v] of Object.entries(extra ?? {})) form.append(k, v);
    return api.upload<T>(path, form);
  },

  /** GET a file and trigger a browser download; filename from Content-Disposition. */
  download: async (path: string, query?: Query, fallbackName = 'download') => {
    const res = await send(path, { method: 'GET' }, query);
    const blob = await res.blob();
    const name = filenameFromDisposition(res.headers.get('content-disposition'), fallbackName);
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return name;
  },
};

export function errorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (err instanceof ApiError) return err.message || fallback;
  if (err instanceof Error) return err.message || fallback;
  return fallback;
}
