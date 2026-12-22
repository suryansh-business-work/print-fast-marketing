import nodemailer from 'nodemailer';
import { decryptSecret } from './crypto.js';
import { HttpError } from './http.js';
import { getSettingsDoc } from '../models/Setting.js';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
}

export async function loadSmtp(): Promise<SmtpConfig> {
  const s = await getSettingsDoc();
  return {
    host: s.smtp?.host ?? '',
    port: s.smtp?.port ?? 587,
    secure: s.smtp?.secure ?? false,
    user: s.smtp?.user ?? '',
    pass: decryptSecret(s.smtp?.passEnc ?? ''),
    fromName: s.smtp?.fromName || s.general?.siteName || 'PrintFast',
    fromEmail: s.smtp?.fromEmail || s.smtp?.user || '',
  };
}

export async function sendMail(
  msg: { to: string | string[]; subject: string; html: string; text: string; replyTo?: string },
  smtp?: SmtpConfig,
) {
  const cfg = smtp ?? (await loadSmtp());
  if (!cfg.host || !cfg.fromEmail) {
    throw new HttpError(503, 'SMTP is not configured yet. Add it under Settings → SMTP.');
  }
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    // Port 465 is implicit TLS; 587/25 upgrade with STARTTLS.
    secure: cfg.secure || cfg.port === 465,
    requireTLS: !cfg.secure && cfg.port === 587,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  try {
    const info = await transport.sendMail({
      from: { name: cfg.fromName, address: cfg.fromEmail },
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      replyTo: msg.replyTo,
    });
    return { messageId: info.messageId };
  } catch (err) {
    throw new HttpError(502, `SMTP error: ${(err as Error).message}`);
  }
}
