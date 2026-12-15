// ============================================================================
// Zoho Forms wiring for the home care quote request, sent by the quote form on
// /lp/home-care/ and by the survey on /lp/home-care/survey/.
//
// The marketing API (roas/server campaign-forms.ts) relays the request and
// confirms the lead only once Zoho has accepted it. The target is the form
// "Home Care Campaign Quote Request" (HomeCareCampaignQuoteRequest). Field
// names and option text below come from that form's exported HTML
// (2026-12-14). Zoho renumbers field names whenever a form is edited: after any
// change to the form, re-export it and re-check every name here.
//
// What the export says:
// - Every page question has its own field: agency services `Checkbox`, goals
//   `Checkbox1`, audiences `Checkbox2`, mail history `Radio` and
//   `SingleLine2`-`SingleLine4`, challenges `Checkbox3`.
// - The form asks for the service territory twice: `SingleLine` (optional, in
//   the targeting section) and `SingleLine7` (mandatory, by the contact
//   details). Visitors give it once; it goes into both.
// - Text fields are capped at 255 characters by Zoho.
// - `PhoneNumber_countrycode` is a US number with the country code disabled:
//   ten digits, nothing else.
// - `Currency` takes a plain amount; `Date` is dd-MMM-yyyy ("05-Jan-2027").
// - Consent is `Checkbox5`, whose only option is the sentence below.
// ============================================================================

import { submitCampaignForm } from './campaign-form';
import { recordFormSubmission } from './cms-forms';
import type { HomeCareSelections } from './home-care-form';

/** "Which services interest you?", spelled exactly as Zoho stores it. */
export const ZOHO_HOME_CARE_SERVICES = [
  'Targeted direct mail postcards',
  'Social media content and management',
  'Facebook and Instagram advertising',
  'Google advertising',
  'ChatGPT advertising',
  'Help choosing the right marketing mix',
] as const;

/** The consent box's one option. Zoho refuses any other value. */
export const ZOHO_HOME_CARE_CONSENT = 'I accept the Terms and Conditions and agree to be contacted';

/** Zoho caps single-line fields at this many characters. */
export const ZOHO_SINGLE_LINE_MAX = 255;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2027-01-05" (an `<input type="date">` value) to Zoho's "05-Jan-2027". */
export const toZohoDate = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return '';
  const [, year, month, day] = match;
  return `${day}-${MONTHS[Number(month) - 1]}-${year}`;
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
  /** The targeting and experience questions. */
  answers?: HomeCareSelections;
  /** The landing page's selections summary, only when the visitor rewrote it. */
  selections?: string;
  /** Whole dollars, digits only, or empty. */
  budget?: string;
  /** `<input type="date">` value, or empty. */
  startDate?: string;
  /** Free text; anything the form has no field of its own for goes here too. */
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
  const text = (name: string, value: string | undefined) => {
    const v = value?.trim().slice(0, ZOHO_SINGLE_LINE_MAX);
    if (v) data.append(name, v);
  };
  const each = (name: string, values: string[] | undefined) => values?.forEach((v) => data.append(name, v));

  data.append('zf_referrer_name', input.pageUrl ?? '');
  data.append('zf_redirect_url', '');
  data.append('zc_gad', input.gclid ?? '');

  const a = input.answers ?? {};
  each('Checkbox', a.agencyServices);
  each('Checkbox1', a.goals);
  text('SingleLine', input.territory);
  each('Checkbox2', a.audiences);
  text('SingleLine1', a.communities);
  if (a.usedMail) data.append('Radio', a.usedMail);
  // The mail questions only apply to agencies that have mailed before.
  if (a.usedMail === 'Yes') {
    text('SingleLine2', a.mailWhere);
    text('SingleLine3', a.mailWhat);
    text('SingleLine4', a.mailResults);
  }
  each('Checkbox3', a.challenges);

  text('SingleLine5', input.fullName);
  text('SingleLine6', input.agency);
  data.append('Email', input.email.trim());
  data.append('PhoneNumber_countrycode', input.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''));
  text('SingleLine7', input.territory);
  each('Checkbox4', input.services);

  const budget = input.budget?.replace(/\D/g, '');
  if (budget) data.append('Currency', budget);
  const date = input.startDate ? toZohoDate(input.startDate) : '';
  if (date) data.append('Date', date);
  // The form has no field for these two, so they follow the visitor's own text.
  const info = [
    input.additionalInfo?.trim(),
    a.workedWell?.trim() && `What has worked well: ${a.workedWell.trim()}`,
    input.selections?.trim() && `Visitor's notes on their selections:\n${input.selections.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  if (info) data.append('MultiLine', info);

  if (input.consent) data.append('Checkbox5', ZOHO_HOME_CARE_CONSENT);

  return data;
};

export const submitHomeCareQuoteToZoho = async (input: HomeCareQuoteInput): Promise<void> => {
  recordFormSubmission('home-care', input);
  await submitCampaignForm('home-care', buildHomeCareFormData(input));
};
