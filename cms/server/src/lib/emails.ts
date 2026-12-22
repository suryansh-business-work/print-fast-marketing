import mjml2html from 'mjml';
import { config } from '../config.js';
import { escapeHtml } from './text.js';

/**
 * Every e-mail is authored in MJML and compiled to table-based HTML that holds
 * up in Outlook and Gmail. Brand: red #ED1C24, navy #0f2747.
 */
const RED = '#ED1C24';
const NAVY = '#0f2747';
const INK = '#43495b';

const layout = (opts: { preheader: string; heading: string; body: string }) => `
<mjml>
  <mj-head>
    <mj-title>${escapeHtml(opts.heading)}</mj-title>
    <mj-preview>${escapeHtml(opts.preheader)}</mj-preview>
    <mj-font name="Inter" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" />
    <mj-attributes>
      <mj-all font-family="Inter, Segoe UI, Roboto, Helvetica, Arial, sans-serif" />
      <mj-text font-size="15px" line-height="24px" color="${INK}" />
      <mj-button background-color="${RED}" color="#ffffff" font-size="15px" font-weight="700" border-radius="999px" inner-padding="14px 28px" />
    </mj-attributes>
    <mj-style>
      .kv td { padding: 6px 0; vertical-align: top; font-size: 14px; }
      .kv td.k { color: #677188; width: 38%; padding-right: 12px; }
      a { color: ${RED}; }
    </mj-style>
  </mj-head>
  <mj-body background-color="#f6f7f9">
    <mj-section padding="24px 0 0">
      <mj-column>
        <mj-image src="${config.publicUrl}/logo/pf-bp-logo-light.png" alt="PrintFast" width="170px" href="${config.publicUrl}/" />
      </mj-column>
    </mj-section>
    <mj-wrapper padding="16px 12px">
      <mj-section background-color="#ffffff" border-radius="16px 16px 0 0" padding="0">
        <mj-column>
          <mj-divider border-color="${RED}" border-width="4px" padding="0" />
        </mj-column>
      </mj-section>
      <mj-section background-color="#ffffff" border-radius="0 0 16px 16px" padding="28px 28px 32px">
        <mj-column>
          <mj-text font-size="22px" line-height="30px" font-weight="700" color="${NAVY}" padding-bottom="8px">${escapeHtml(opts.heading)}</mj-text>
          ${opts.body}
        </mj-column>
      </mj-section>
    </mj-wrapper>
    <mj-section padding="0 0 32px">
      <mj-column>
        <mj-text align="center" font-size="12px" line-height="18px" color="#8690a3">
          PrintFast · Marketing for home service businesses<br />
          <a href="${config.publicUrl}/" style="color:#8690a3">print-fast.com</a>
        </mj-text>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>`;

const compile = (mjml: string) => {
  const out = mjml2html(mjml, { validationLevel: 'soft', minify: false });
  return out.html;
};

const button = (href: string, label: string) =>
  `<mj-button href="${escapeHtml(href)}" align="left" padding-top="16px">${escapeHtml(label)}</mj-button>`;
const text = (html: string) => `<mj-text>${html}</mj-text>`;
const small = (html: string) => `<mj-text font-size="13px" line-height="20px" color="#8690a3">${html}</mj-text>`;

const adminUrl = (p: string) => `${config.publicUrl}/admin${p}`;

export function inviteEmail(p: { name: string; email: string; inviterName: string; token: string; permissions: string[] }) {
  const link = adminUrl(`/accept-invite?token=${encodeURIComponent(p.token)}`);
  const heading = 'You’re invited to the PrintFast admin';
  const html = compile(
    layout({
      preheader: `${p.inviterName} invited you to manage the PrintFast website.`,
      heading,
      body: [
        text(`Hi ${escapeHtml(p.name || p.email)},`),
        text(`<strong>${escapeHtml(p.inviterName)}</strong> invited you to the PrintFast admin portal with access to: <strong>${escapeHtml(p.permissions.join(', '))}</strong>.`),
        text(`Your sign-in e-mail is <strong>${escapeHtml(p.email)}</strong>. Choose a password to activate your account:`),
        button(link, 'Accept invitation'),
        small(`This link expires in 7 days. If the button doesn’t work, paste this into your browser:<br /><a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`),
      ].join('\n'),
    }),
  );
  const text_ = `${p.inviterName} invited you to the PrintFast admin (${p.permissions.join(', ')}).\nSign-in e-mail: ${p.email}\nAccept: ${link}\nThe link expires in 7 days.`;
  return { subject: heading, html, text: text_ };
}

export function credentialsEmail(p: { loginEmail: string; token: string }) {
  const link = adminUrl(`/reset-password?token=${encodeURIComponent(p.token)}`);
  const login = adminUrl('/login');
  const heading = 'PrintFast admin sign-in details';
  const html = compile(
    layout({
      preheader: 'Your PrintFast admin account and a link to set a password.',
      heading,
      body: [
        text('Someone asked for the PrintFast admin credentials to be sent to this address.'),
        `<mj-table css-class="kv" padding-top="8px">
          <tr><td class="k">Admin portal</td><td><a href="${escapeHtml(login)}">${escapeHtml(login)}</a></td></tr>
          <tr><td class="k">Sign-in e-mail</td><td><strong>${escapeHtml(p.loginEmail)}</strong></td></tr>
        </mj-table>`,
        text('Passwords are stored encrypted and can’t be e-mailed. If you don’t remember it, set a new one here:'),
        button(link, 'Set a new password'),
        small('The link works once and expires in 1 hour. If you didn’t ask for this, you can ignore this e-mail — nothing has changed.'),
      ].join('\n'),
    }),
  );
  const text_ = `PrintFast admin portal: ${login}\nSign-in e-mail: ${p.loginEmail}\nSet a new password (1 hour, one use): ${link}`;
  return { subject: heading, html, text: text_ };
}

export function resetEmail(p: { name: string; token: string }) {
  const link = adminUrl(`/reset-password?token=${encodeURIComponent(p.token)}`);
  const heading = 'Reset your PrintFast admin password';
  const html = compile(
    layout({
      preheader: 'Use this link to choose a new password.',
      heading,
      body: [
        text(`Hi ${escapeHtml(p.name || 'there')},`),
        text('We received a request to reset your PrintFast admin password.'),
        button(link, 'Choose a new password'),
        small('The link works once and expires in 1 hour. If you didn’t ask for this, ignore this e-mail.'),
      ].join('\n'),
    }),
  );
  return { subject: heading, html, text: `Reset your PrintFast admin password (1 hour, one use): ${link}` };
}

export function testEmail(p: { by: string }) {
  const heading = 'SMTP test successful';
  const html = compile(
    layout({
      preheader: 'Your PrintFast SMTP settings work.',
      heading,
      body: [
        text(`This test was sent from the PrintFast admin by <strong>${escapeHtml(p.by)}</strong>.`),
        text('If you can read this, outgoing e-mail (invites, password links and form notifications) is working.'),
        button(adminUrl('/settings'), 'Open settings'),
      ].join('\n'),
    }),
  );
  return { subject: 'PrintFast SMTP test', html, text: `SMTP test sent from the PrintFast admin by ${p.by}.` };
}

const pretty = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** `test` marks the sample sent from Settings → Form submissions: no real submission to open. */
export function submissionEmail(p: { form: string; fields: Record<string, string>; pageUrl: string; id: string; test?: boolean }) {
  const rows = Object.entries(p.fields)
    .slice(0, 40)
    .map(([k, v]) => `<tr><td class="k">${escapeHtml(pretty(k))}</td><td>${escapeHtml(v).replace(/\n/g, '<br />')}</td></tr>`)
    .join('');
  const heading = p.test ? 'Test form notification' : `New ${pretty(p.form)} submission`;
  const html = compile(
    layout({
      preheader: p.test ? 'A sample of the e-mail you get for every form submission.' : `A visitor submitted the ${p.form} form on print-fast.com.`,
      heading,
      body: [
        text(p.test ? 'This is a sample. Nothing was submitted on the website.' : p.pageUrl ? `Submitted from <a href="${escapeHtml(p.pageUrl)}">${escapeHtml(p.pageUrl)}</a>` : 'Submitted on the website.'),
        `<mj-table css-class="kv" padding-top="4px">${rows}</mj-table>`,
        button(adminUrl(p.test ? '/settings/forms' : `/submissions?open=${p.id}`), p.test ? 'Open form settings' : 'View in admin'),
      ].join('\n'),
    }),
  );
  const text_ = Object.entries(p.fields).map(([k, v]) => `${pretty(k)}: ${v}`).join('\n');
  return { subject: `${heading} — PrintFast`, html, text: `${heading}\n${p.pageUrl}\n\n${text_}` };
}

/**
 * Thank-you to the visitor (Settings → Form submissions). The subject and message are the
 * admin's own words. The visitor's answers are never repeated here: the address comes from a
 * public form, so echoing their text to it would let anyone send arbitrary text to anyone.
 */
export function submissionReceiptEmail(p: { subject: string; message: string }) {
  const html = compile(
    layout({
      preheader: p.message.split('\n')[0].slice(0, 120),
      heading: p.subject,
      body: [
        text(escapeHtml(p.message).replace(/\n/g, '<br />')),
        small('You are receiving this because this address was entered on a form at print-fast.com. If that wasn’t you, you can ignore this e-mail.'),
      ].join('\n'),
    }),
  );
  return { subject: p.subject, html, text: `${p.message}\n\nYou are receiving this because this address was entered on a form at print-fast.com. If that wasn’t you, you can ignore this e-mail.` };
}
