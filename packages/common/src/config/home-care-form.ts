// ============================================================================
// Rules for the home care quote request, shared by the landing page's quote
// form (/lp/home-care/) and the step-by-step survey (/lp/home-care/survey/).
//
// Both pages send through `submitHomeCareQuoteToZoho` (zoho-home-care.ts), so
// they must agree on what a valid request is. Keep every rule and message here:
// a change made in one page's script would let the two drift.
//
// The rules mirror what Zoho enforces, so a request that passes here is one
// Zoho will store rather than refuse.
// ============================================================================

/**
 * The checks as `pattern` attribute sources. String.raw because a quoted
 * attribute in a template drops the backslashes.
 */
export const HOME_CARE_PATTERNS = {
  email: String.raw`[^\s@]+@[^\s@]+\.[^\s@]{2,}`,
  phone: String.raw`(\+?1[\s.\-]?)?\(?[2-9]\d{2}\)?[\s.\-]?\d{3}[\s.\-]?\d{4}`,
  budget: String.raw`\$?\s*\d{1,3}(,?\d{3})*`,
} as const;

/** A `pattern` attribute matches the whole value, so these do too. */
const whole = (source: string) => new RegExp(`^(?:${source})$`, 'u');
const EMAIL_RE = whole(HOME_CARE_PATTERNS.email);
const BUDGET_RE = whole(HOME_CARE_PATTERNS.budget);

/** Longest text each optional free-text answer may be. */
export const HOME_CARE_MAX_LENGTH = {
  short: 255,
  long: 5000,
} as const;

/** "(732) 555-0100" or "+1 732 555 0100" to "7325550100". */
export const phoneDigits = (raw: string): string => {
  const d = raw.replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
};

/** Today in the visitor's time zone, as an `<input type="date">` value. */
export const todayIso = (): string => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** What the browser knows about a field beyond its text. Optional off-page. */
export type FieldState = Partial<Pick<ValidityState, 'typeMismatch' | 'badInput'>>;
type Rule = (value: string, state?: FieldState) => string;

const maxLength = (limit: number): Rule => (v) =>
  v.length > limit ? `Keep this under ${limit.toLocaleString('en-US')} characters.` : '';

/**
 * One rule per field, keyed by the field's `name`. Each returns the message to
 * show, or "" when the (trimmed) value is acceptable.
 */
export const homeCareRules: Record<string, Rule> = {
  fullName: (v) =>
    !v ? 'Enter your full name.' : v.length < 2 || !/\p{L}/u.test(v) ? 'Enter a valid name.' : '',
  agency: (v) => (!v ? 'Enter your agency name.' : v.length < 2 ? 'Enter a valid agency name.' : ''),
  email: (v, state) =>
    !v
      ? 'Enter your business email.'
      : state?.typeMismatch || !EMAIL_RE.test(v)
        ? 'Enter an email like name@agency.com.'
        : '',
  phone: (v) => {
    if (!v) return 'Enter your phone number.';
    const d = phoneDigits(v);
    return d.length !== 10 || /^[01]/.test(d) ? 'Enter a 10-digit US phone number, like 732-555-0100.' : '';
  },
  territory: (v) =>
    !v ? 'Enter the towns, ZIP codes or counties you serve.' : v.length < 2 ? 'Enter a valid service territory.' : '',
  budget: (v) => {
    if (!v) return '';
    if (!BUDGET_RE.test(v)) return 'Enter a whole dollar amount, like 5,000.';
    return Number(v.replace(/\D/g, '')) < 1 ? 'Enter an amount greater than zero.' : '';
  },
  startDate: (v, state) => {
    if (!v) return state?.badInput ? 'Enter a complete date.' : '';
    if (v < todayIso()) return 'Choose today or a later date.';
    const max = new Date();
    max.setFullYear(max.getFullYear() + 2);
    return new Date(v) > max ? 'Choose a date within the next two years.' : '';
  },
  communities: maxLength(HOME_CARE_MAX_LENGTH.short),
  mailWhere: maxLength(HOME_CARE_MAX_LENGTH.short),
  mailWhat: maxLength(HOME_CARE_MAX_LENGTH.short),
  mailResults: maxLength(HOME_CARE_MAX_LENGTH.short),
  workedWell: maxLength(HOME_CARE_MAX_LENGTH.short),
  selections: maxLength(HOME_CARE_MAX_LENGTH.long),
  additionalInfo: maxLength(HOME_CARE_MAX_LENGTH.long),
};

export const HOME_CARE_MESSAGES = {
  services: 'Select at least one service.',
  consent: 'Please accept the Terms and Conditions to continue.',
  summary: 'Please fix the highlighted fields.',
} as const;

/** The visitor's answers to the questions Zoho has no field of its own for. */
export interface HomeCareSelections {
  agencyServices?: string[];
  goals?: string[];
  audiences?: string[];
  communities?: string;
  usedMail?: string;
  mailWhere?: string;
  mailWhat?: string;
  mailResults?: string;
  challenges?: string[];
  workedWell?: string;
}

/**
 * Those answers as the "Agency services / goals / audiences" text Zoho
 * receives, one labelled line per answered question.
 */
export const homeCareSelectionsSummary = (s: HomeCareSelections): string => {
  const lines: string[] = [];
  const add = (label: string, items: string[] | string | undefined) => {
    const text = (Array.isArray(items) ? items.join('; ') : items ?? '').trim();
    if (text) lines.push(`${label}: ${text}`);
  };
  add('Services provided', s.agencyServices);
  add('Goals', s.goals);
  add('Audiences', s.audiences);
  add('Communities', s.communities);
  add('Used direct mail before', s.usedMail);
  add('Mailed in', s.mailWhere);
  add('What and how often', s.mailWhat);
  add('Results', s.mailResults);
  add('Biggest challenges', s.challenges);
  add('What worked well', s.workedWell);
  return lines.join('\n');
};
