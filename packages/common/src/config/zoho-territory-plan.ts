// ============================================================================
// Zoho Forms wiring for the Territory Plan form on the direct mail + social
// media landing page (/lp/direct-mail-social-media-marketing/).
//
// The marketing API verifies Zoho acceptance before confirming a lead.
// The target here is the form "PF Landing Page (Oct 2026 - New site)". Every
// field name and option value below was checked on 2026-10-28 with the 409
// probe described in `zoho-contact.ts`, and cross-checked against the form's
// exported HTML. What the probe showed beyond the export:
//
// - Dropdown and checkbox values must match Zoho's option text exactly. The
//   page's earlier "First week of December" was refused outright.
// - The old "landing window" radio is switched off in Zoho and replaced by a
//   mandatory date field, "Date", in the form MMMM-dd-yyyy ("December-05-2026").
//   "Dec-05-2026" and "December-5-2026" are refused; any year is accepted
//   (checked 2026-12-17). Do not send "Radio" any more.
// - The phone number must be digits only; "(555) 010-0000" is refused.
// - The email needs a dot in its domain, and so does the website. The website
//   does not need a scheme: "example.com" is accepted.
// - A stored record is answered 302 to the form's thank-you redirect,
//   https://www.print-fast.com/thank-you.html, which 404s. The browser follows
//   that redirect out of sight, so a 404 in the console after a submit is that
//   page, not Zoho refusing the record (a refusal is a 409).
// ============================================================================

import { appendZohoPhone, splitPhone } from './zoho-contact';

import { submitCampaignForm } from './campaign-form';
import { recordFormSubmission } from './cms-forms';

/** The option lists, spelled exactly as Zoho stores them. The page renders these verbatim. */
export const ZOHO_TRADES = [
  'HVAC',
  'Plumbing',
  'Electrical',
  'Roofing',
  'Landscaping',
  'Pest control',
  'Painting',
  'House cleaning',
  'Fencing',
  'Pool',
  'Garage door',
  'Other home service',
  'Home Care/Senior Services',
] as const;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/**
 * "2026-12-05", as the page's date input gives it, as Zoho's "December-05-2026".
 * Zoho's "Date" field wants exactly MMMM-dd-yyyy. Exported for testing.
 */
export const zohoLandingDate = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const month = match ? MONTH_NAMES[Number(match[2]) - 1] : undefined;
  if (!match || !month) throw new Error(`Not a YYYY-MM-DD date: ${isoDate}`);
  return `${month}-${match[3]}-${match[1]}`;
};

export const ZOHO_AD_CHANNELS = [
  'Meta (Facebook and Instagram)',
  'Google and YouTube',
  'ChatGPT ads',
  'Just the mail for now',
] as const;

/** The channel that rules out the other three. */
export const ZOHO_MAIL_ONLY_CHANNEL: (typeof ZOHO_AD_CHANNELS)[number] = 'Just the mail for now';

export const ZOHO_AD_SPEND = [
  'Not sure yet',
  'Under $500',
  '$500 to $1,000',
  '$1,000 to $2,500',
  '$2,500 to $5,000',
  '$5,000+',
] as const;

/**
 * One Territory Plan request. Mandatory in Zoho: trade, towns, landing date,
 * both halves of the name, email, phone, company and the terms box.
 */
export interface TerritoryPlanInput {
  trade: string;
  towns: string;
  /** Preferred start date, as the date input gives it: YYYY-MM-DD. */
  startDate: string;
  channels: string[];
  spend?: string;
  firstName: string;
  lastName: string;
  email: string;
  /** As typed: formatting and a leading "+code" are both fine. */
  phone: string;
  company: string;
  /** Optional in Zoho, but validated by it when present. */
  website?: string;
  consent: boolean;
  /** Page the lead came from, query string included, for `zf_referrer_name`. */
  pageUrl?: string;
  /** Google Ads click ID, for `zc_gad` when the form's CRM integration tracks it. */
  gclid?: string;
}

/** Maps the form's values onto Zoho's field names. Exported for testing. */
export const buildTerritoryPlanFormData = (input: TerritoryPlanInput): FormData => {
  const data = new FormData();

  data.append('zf_referrer_name', input.pageUrl ?? '');
  data.append('zf_redirect_url', '');
  data.append('zc_gad', input.gclid ?? '');

  data.append('Dropdown', input.trade);
  data.append('SingleLine1', input.towns.trim());
  data.append('Date', zohoLandingDate(input.startDate));
  for (const channel of input.channels) data.append('Checkbox', channel);
  if (input.spend) data.append('Dropdown1', input.spend);

  data.append('Name_First', input.firstName.trim());
  data.append('Name_Last', input.lastName.trim());
  data.append('Email1', input.email.trim());
  appendZohoPhone(data, splitPhone(input.phone));
  data.append('SingleLine', input.company.trim());

  // Zoho 409s on a website it cannot parse, so a blank one sends no field at all.
  const website = input.website?.trim();
  if (website) data.append('Website', website);

  if (input.consent) data.append('TermsConditions', 'on');

  return data;
};

export const submitTerritoryPlanToZoho = async (input: TerritoryPlanInput): Promise<void> => {
  recordFormSubmission('territory-plan', input);
  await submitCampaignForm('territory-plan', buildTerritoryPlanFormData(input));
};
