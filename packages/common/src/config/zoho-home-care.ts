// ============================================================================
// Zoho Forms wiring for the quote form on the home care landing page
// (/lp/home-care/).
//
// Same transport as `zoho-contact.ts`, so read its header first: the browser
// posts straight at the published form's `htmlRecords/submit` endpoint, cannot
// read Zoho's reply, and a rejected record looks exactly like a stored one.
// The target is the form "Lead form (Homecare landing page - Dec 2026)". Field
// names, option text and mandatory fields below come from that form's exported
// HTML (2026-12-10). Unlike the other two forms they have NOT yet been checked
// against the live endpoint with the 409 probe described in `zoho-contact.ts`;
// do that, or send one real test lead, before relying on it.
//
// What the export says Zoho will check:
// - Mandatory: both halves of the name, email, both phone halves, company
//   (`SingleLine`), service territory (`SingleLine1`), the services
//   multi-select (`MultipleChoice1`) and the terms box.
// - `Number` (approximate budget) is a numeric field: digits only. A range like
//   "$20-50K" would get the whole record refused, so the page asks for a dollar
//   figure and sends its digits.
// - `DateTime_*` (preferred timing) is a date-time field in MMMM-dd-yyyy, with
//   separate hour / minute / AM-PM selects. The page asks only for a date, so a
//   fixed 09:00 AM goes with it to make the value complete.
// - The form has no field for the page's own questions (services, goals,
//   audiences, mail history). Those go into `MultiLine1`, under the visitor's
//   own additional information, as a summary the visitor sees and can edit
//   before sending.
// ============================================================================

import { appendZohoPhone } from './zoho-contact';

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

/** `.../formperma/<key>/htmlRecords/submit`: override per environment. */
export const ZOHO_HOME_CARE_FORM_ACTION =
  env.PUBLIC_ZOHO_HOME_CARE_FORM_URL ||
  'https://forms.zohopublic.com/printfastllc/form/LeadformHomecarelandingpageDec2026/formperma/_l1Z7Aw1tPoPW_d98qKat2BPzhrLfSI0FB1uZmE95GE/htmlRecords/submit';

/** "What service(s) are you interested in?", spelled exactly as Zoho stores it. */
export const ZOHO_HOME_CARE_SERVICES = [
  'Targeted direct mail postcards',
  'Social media content and management',
  'Facebook and Instagram advertising',
  'Google advertising',
  'ChatGPT advertising',
  'Help choosing the right marketing mix',
] as const;

/** Zoho rejects a record whose mandatory field is blank. */
const MANDATORY_PLACEHOLDER = '-';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2027-01-05" (an `<input type="date">` value) to Zoho's "January-05-2027". */
export const toZohoDate = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return '';
  const [, year, month, day] = match;
  return `${MONTHS[Number(month) - 1]}-${day}-${year}`;
};

/** "Jane van der Berg" to first "Jane", last "van der Berg". */
export const splitFullName = (fullName: string) => {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    first: parts[0] ?? MANDATORY_PLACEHOLDER,
    last: parts.slice(1).join(' ') || MANDATORY_PLACEHOLDER,
  };
};

export interface HomeCareQuoteInput {
  fullName: string;
  agency: string;
  email: string;
  /** Ten-digit US number, digits only. */
  phone: string;
  territory: string;
  /** Any of `ZOHO_HOME_CARE_SERVICES`; at least one. */
  services: string[];
  /** Whole dollars, digits only, or empty. */
  budget?: string;
  /** `<input type="date">` value, or empty. */
  startDate?: string;
  /** The page's selections summary, as the visitor left it. */
  selections?: string;
  additionalInfo?: string;
  consent: boolean;
  /** Page the lead came from, query string included, for `zf_referrer_name`. */
  pageUrl?: string;
  /** Google Ads click ID, for `zc_gad`. */
  gclid?: string;
}

/** Maps the form's values onto Zoho's field names. Exported for testing. */
export const buildHomeCareFormData = (input: HomeCareQuoteInput): FormData => {
  const data = new FormData();

  data.append('zf_referrer_name', input.pageUrl ?? '');
  data.append('zf_redirect_url', '');
  data.append('zc_gad', input.gclid ?? '');

  const { first, last } = splitFullName(input.fullName);
  data.append('Name_First', first);
  data.append('Name_Last', last);
  data.append('Email1', input.email.trim());
  appendZohoPhone(data, { countryCode: '+1', number: input.phone.replace(/\D/g, '') });
  data.append('SingleLine', input.agency.trim());
  data.append('SingleLine1', input.territory.trim());
  for (const service of input.services) data.append('MultipleChoice1', service);

  const budget = input.budget?.replace(/\D/g, '');
  if (budget) data.append('Number', budget);

  const date = input.startDate ? toZohoDate(input.startDate) : '';
  if (date) {
    data.append('DateTime_date', date);
    data.append('DateTime_hours', '09');
    data.append('DateTime_minutes', '00');
    data.append('DateTime_meridiem', 'AM');
  }

  const notes = [
    input.selections?.trim() && `Agency services / goals / audiences:\n${input.selections.trim()}`,
    input.additionalInfo?.trim() && `Additional information:\n${input.additionalInfo.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  if (notes) data.append('MultiLine1', notes);

  if (input.consent) data.append('TermsConditions', 'on');

  return data;
};

/**
 * Sends one quote request to Zoho without leaving the page. `no-cors` for the
 * reason given on `submitContactToZoho`: resolves once the request is sent,
 * throws only when it could not be sent at all.
 */
export const submitHomeCareQuoteToZoho = async (input: HomeCareQuoteInput): Promise<void> => {
  await fetch(ZOHO_HOME_CARE_FORM_ACTION, {
    method: 'POST',
    mode: 'no-cors',
    credentials: 'omit',
    body: buildHomeCareFormData(input),
  });
};
