import { SITE_URLS } from './sites';

export async function submitCampaignForm(form: string, fields: FormData) {
  // Keep the campaign on the CRM record when the visitor returns without a query string.
  const referrer = new URL(location.href);
  const trackingKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_id', 'ad_group_id'];
  let campaign: Record<string, string> = {};
  let attributionAllowed = false;
  try {
    const prefs = JSON.parse(localStorage.getItem('pf-cookie-consent-v1') || 'null')?.categories;
    attributionAllowed = prefs?.analytics === true || prefs?.marketing === true;
    if (attributionAllowed) {
      campaign = JSON.parse(sessionStorage.getItem('pf-campaign-session') || '{}');
    }
  } catch { /* Keep the essential form usable when storage is unavailable. */ }
  if (!attributionAllowed) {
    fields.set('zc_gad', '');
    referrer.searchParams.delete('gclid');
    referrer.searchParams.delete('oai_click_id');
  }
  for (const key of trackingKeys) {
    if (campaign?.[key]) referrer.searchParams.set(key, campaign[key]);
    else referrer.searchParams.delete(key);
  }
  fields.set('zf_referrer_name', referrer.href);
  const body = new URLSearchParams();
  for (const [key, value] of fields) body.append(key, String(value));
  const response = await fetch(`${SITE_URLS.roasApi}/api/v1/campaign-forms/${form}`, {
    method: 'POST', body, credentials: 'omit', redirect: 'error',
  });
  if (response.status !== 204) throw new Error('Lead submission was not confirmed.');
}
