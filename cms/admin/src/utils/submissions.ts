import type { Submission } from '../types';
import { humanizeKey } from './format';

/** Pick a name + email summary out of free-form submission fields. */
export function submissionSummary(s: Submission): { primary: string; secondary: string } {
  const entries = Object.entries(s.fields || {}).filter(([, v]) => typeof v === 'string' && v.trim());
  const find = (re: RegExp) => entries.find(([k]) => re.test(k))?.[1]?.trim();
  const first = find(/first.?name/i);
  const last = find(/last.?name/i);
  const name = find(/^(full.?)?name$/i) || find(/name/i) || [first, last].filter(Boolean).join(' ');
  const email = find(/e-?mail/i);
  const phone = find(/phone|mobile|tel/i);
  const company = find(/company|business|organi[sz]ation/i);
  const primary = name || email || entries[0]?.[1] || '(no fields)';
  const secondary = [name ? email : undefined, phone, company].filter(Boolean).join(' · ');
  return { primary, secondary };
}

export function formLabel(key: string): string {
  return humanizeKey(key);
}
