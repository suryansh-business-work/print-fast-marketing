/** Human-readable time zones: "(UTC+05:30) India Standard Time · Kolkata", searchable by city, country name or offset. */

export interface ZoneOption {
  /** IANA id, e.g. "Asia/Kolkata". This is what gets saved. */
  id: string;
  /** "UTC+05:30" */
  offset: string;
  offsetMinutes: number;
  /** "India Standard Time" */
  name: string;
  /** "Kolkata" */
  city: string;
  region: string;
  /** "(UTC+05:30) India Standard Time · Kolkata" */
  label: string;
  /** Lower-cased text the search matches against. */
  haystack: string;
}

const FALLBACK = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'Europe/London', 'Europe/Paris', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];

function ids(): string[] {
  let list: string[] = [];
  try {
    list = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
  } catch {
    list = FALLBACK;
  }
  return list.includes('UTC') ? list : ['UTC', ...list];
}

function part(zone: string, at: Date, style: 'longOffset' | 'long'): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: style }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/** "GMT+05:30" → { text: "UTC+05:30", minutes: 330 }. Plain "GMT" is UTC+00:00. */
function parseOffset(raw: string): { text: string; minutes: number } {
  const m = /GMT([+\u2212-])(\d{1,2})(?::(\d{2}))?/.exec(raw);
  if (!m) return { text: 'UTC+00:00', minutes: 0 };
  const sign = m[1] === '+' ? 1 : -1;
  const h = Number(m[2]);
  const min = Number(m[3] ?? 0);
  return { text: `UTC${sign > 0 ? '+' : '-'}${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, minutes: sign * (h * 60 + min) };
}

const prettyCity = (s: string) => s.replace(/_/g, ' ');

function build(id: string, at: Date): ZoneOption {
  const { text, minutes } = parseOffset(part(id, at, 'longOffset'));
  const parts = id.split('/');
  const region = parts.length > 1 ? parts[0] : 'Other';
  const city = prettyCity(parts[parts.length - 1]);
  const name = id === 'UTC' ? 'Coordinated Universal Time' : part(id, at, 'long') || id;
  const label = id === 'UTC' ? `(${text}) ${name}` : `(${text}) ${name} · ${city}`;
  return { id, offset: text, offsetMinutes: minutes, name, city, region, label, haystack: `${id} ${id.replace(/[_/]/g, ' ')} ${name} ${text} ${text.replace('UTC', 'GMT')} ${text.replace(':', '')}`.toLowerCase() };
}

let cache: { at: number; list: ZoneOption[] } | null = null;

/** Every zone, ordered west to east. Offsets reflect today's daylight saving, so the list is rebuilt hourly. */
export function zoneOptions(): ZoneOption[] {
  const now = Date.now();
  if (cache && now - cache.at < 3_600_000) return cache.list;
  const at = new Date(now);
  const list = ids().map((id) => build(id, at)).sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.city.localeCompare(b.city));
  cache = { at: now, list };
  return list;
}

export function describeZone(id: string): ZoneOption {
  return zoneOptions().find((z) => z.id === id) ?? build(id, new Date());
}

export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function matchesZone(z: ZoneOption, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => z.haystack.includes(w));
}

/** "Tuesday, December 22, 2026 · 3:42 PM" in the given zone. */
export function nowIn(zone: string, language?: string, at: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat(language || undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone }).format(at);
  } catch {
    return '';
  }
}
