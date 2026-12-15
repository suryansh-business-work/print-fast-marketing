// ============================================================================
// Copies every website form submission into the PrintFast CMS, where admins
// see it under print-fast.com/admin → Form submissions.
//
// Zoho stays the system of record: this is fire-and-forget, never awaited by a
// form, and swallows every error, so a CMS outage can't cost a single lead.
// ============================================================================

import { SITE_URLS } from './sites';

type Value = string | number | boolean | null | undefined | Value[] | { [k: string]: Value };

// Ad-click identifiers stay out of the CMS copy; Zoho handles attribution.
const DROP_KEYS = new Set(['gclid', 'pageUrl', 'consent']);
const DROP_PARAMS = ['gclid', 'oai_click_id', 'fbclid', 'msclkid'];

const pretty = (v: Value): string => {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(pretty).filter(Boolean).join(', ');
  if (typeof v === 'object') return '';
  return String(v).trim();
};

const flatten = (input: Record<string, Value>, prefix = '', out: Record<string, string> = {}) => {
  for (const [key, value] of Object.entries(input)) {
    if (!prefix && DROP_KEYS.has(key)) continue;
    const name = prefix ? `${prefix} ${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, name, out);
    else {
      const text = pretty(value);
      if (text) out[name] = text.slice(0, 5000);
    }
  }
  return out;
};

const cleanUrl = (raw: string) => {
  try {
    const url = new URL(raw);
    DROP_PARAMS.forEach((p) => url.searchParams.delete(p));
    return url.href;
  } catch {
    return '';
  }
};

export function recordFormSubmission(form: string, input: object): void {
  try {
    if (typeof window === 'undefined') return;
    const fields = flatten(input as Record<string, Value>);
    if (!Object.keys(fields).length) return;
    void fetch(`${SITE_URLS.main}/api/cms/forms/${encodeURIComponent(form)}`, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields,
        pageUrl: cleanUrl(location.href),
        referrer: cleanUrl(document.referrer),
      }),
    }).catch(() => undefined);
  } catch {
    /* never let the copy interfere with the real submission */
  }
}
