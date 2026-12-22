export function formatBytes(bytes: number | null | undefined, decimals = 1): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 ? 0 : decimals)} ${units[i]}`;
}

/** A post is live only once its publish date has passed: a future date on a published post means "scheduled". */
export function postState(p: { status: string; publishedAt: string | null }): 'draft' | 'scheduled' | 'published' {
  if (p.status !== 'published') return 'draft';
  return p.publishedAt && new Date(p.publishedAt).getTime() > Date.now() ? 'scheduled' : 'published';
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat().format(n);
}

// Settings → Site preferences → Language & time: how dates read across the portal.
export type DateFormatStyle = 'medium' | 'short' | 'long' | 'iso';
export interface DisplayPreferences {
  language?: string;
  timeZone?: string;
  dateFormat: DateFormatStyle;
}
let display: DisplayPreferences = { dateFormat: 'medium' };

const displayListeners = new Set<() => void>();

export function setDisplayPreferences(p: Partial<DisplayPreferences>) {
  display = { ...display, ...p, language: p.language || undefined, timeZone: p.timeZone || undefined };
  displayListeners.forEach((l) => l());
}

/** For useSyncExternalStore: components that show the live clock re-render when the site time zone changes. */
export function subscribeDisplayPreferences(listener: () => void) {
  displayListeners.add(listener);
  return () => {
    displayListeners.delete(listener);
  };
}
export const getDisplayPreferences = () => display;

/** Loaded once at start-up (no sign-in needed) and again after Site preferences are saved. */
export function loadDisplayPreferences() {
  return fetch('/api/cms/preferences/display', { credentials: 'include' })
    .then((r) => (r.ok ? r.json() : null))
    .then((p: Partial<DisplayPreferences> | null) => {
      if (p) setDisplayPreferences(p);
    })
    .catch(() => undefined);
}
if (typeof window !== 'undefined') void loadDisplayPreferences();

const DATE_STYLES: Record<DateFormatStyle, Intl.DateTimeFormatOptions> = {
  medium: { year: 'numeric', month: 'short', day: 'numeric' },
  short: { year: 'numeric', month: '2-digit', day: '2-digit' },
  long: { year: 'numeric', month: 'long', day: 'numeric' },
  iso: { year: 'numeric', month: '2-digit', day: '2-digit' },
};

function dateParts(d: Date, withTime: boolean): string {
  const tz = display.timeZone;
  if (display.dateFormat === 'iso') {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { ...DATE_STYLES.iso, ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}), timeZone: tz })
        .formatToParts(d)
        .map((p) => [p.type, p.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}${withTime ? ` ${parts.hour}:${parts.minute}` : ''}`;
  }
  const opts: Intl.DateTimeFormatOptions = { ...DATE_STYLES[display.dateFormat], ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}), timeZone: tz };
  try {
    return d.toLocaleString(display.language, opts);
  } catch {
    return d.toLocaleString(undefined, { ...opts, timeZone: undefined });
  }
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return dateParts(d, false);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return dateParts(d, true);
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return '—';
  const s = Math.round((Date.now() - d) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days} d ago`;
  return formatDate(iso);
}

/** Seconds → "3d 4h 12m". */
export function humanizeDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  let s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h || d) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

/** ISO → value for <input type="datetime-local"> in the browser's local time. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value → ISO, or null when blank/invalid. */
export function localInputToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 120)
    .replace(/-+$/g, '');
}

export function htmlToText(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

export function absoluteUrl(path: string): string {
  try {
    return new URL(path, window.location.origin).toString();
  } catch {
    return path;
  }
}

export function humanizeKey(key: string): string {
  const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
