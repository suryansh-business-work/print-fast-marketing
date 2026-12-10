import express from 'express';
import cors from 'cors';

const router = express.Router();
const forms: Record<string, string> = {
  'home-care': process.env.PUBLIC_ZOHO_HOME_CARE_FORM_URL ||
    'https://forms.zohopublic.com/printfastllc/form/LeadformHomecarelandingpageDec2026/formperma/_l1Z7Aw1tPoPW_d98qKat2BPzhrLfSI0FB1uZmE95GE/htmlRecords/submit',
  'territory-plan': process.env.PUBLIC_ZOHO_TERRITORY_PLAN_FORM_URL ||
    'https://forms.zohopublic.com/printfastllc/form/PFLandingPageOct2026Newsite/formperma/nnPubVO5Ur1tDN4b2lBs5M5sjqvJfI60En9Ug2i0w8g/htmlRecords/submit',
};
const thankYou = 'https://www.print-fast.com/thank-you.html';

router.use(cors({ origin: ['https://print-fast.com', 'https://www.print-fast.com',
  'https://marketing.print-fast.com', 'http://localhost:9000', 'http://127.0.0.1:9000'] }));
router.post('/:form', express.text({ type: 'application/x-www-form-urlencoded', limit: '32kb' }), async (req, res) => {
  const url = forms[req.params.form];
  if (typeof url !== 'string') return res.sendStatus(404);
  if (typeof req.body !== 'string') return res.sendStatus(400);
  const body = new FormData();
  for (const [key, value] of new URLSearchParams(req.body)) body.append(key, value);
  body.set('zf_redirect_url', thankYou);
  try {
    const upstream = await fetch(url, { method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(25000) });
    const location = new URL(upstream.headers.get('location') || '/', url);
    const formUrl = new URL(url);
    const zohoThanks = location.origin === formUrl.origin &&
      location.pathname.startsWith(formUrl.pathname.split('/formperma/')[0] + '/thankyou/');
    await upstream.body?.cancel();
    if ([302, 303].includes(upstream.status) && (location.href === thankYou || zohoThanks)) {
      return res.sendStatus(204);
    }
    return res.sendStatus(upstream.status === 409 ? 422 : 502);
  } catch {
    return res.sendStatus(502);
  }
});

export default router;
