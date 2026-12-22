/**
 * Settings → Form submissions. Read by routes/forms.ts for every public form post.
 *
 * Stored in Setting.forms. Until it is saved once, the values are derived from the older
 * General settings (notifyOnSubmission + adminEmail) so nothing changes after an upgrade.
 */
import * as yup from 'yup';
import { getSettingsDoc } from '../models/Setting.js';

export const MAX_RECIPIENTS = 10;

export const DEFAULT_CONFIRM_SUBJECT = 'We received your message';
export const DEFAULT_CONFIRM_MESSAGE =
  'Thanks for getting in touch with PrintFast. We’ve received your message and a member of our team will reply shortly.';

const EMAIL = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]{2,}$/;

/** One plain address (no names, lists or comments); safe to use as a recipient. */
export const isEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && EMAIL.test(v);

export const formSettingsSchema = yup.object({
  /** Master switch: off = no form e-mail at all (submissions are still saved). */
  enabled: yup.boolean().default(true),
  /** Team addresses that get a copy of every submission. */
  recipients: yup
    .array(
      yup
        .string()
        .trim()
        .lowercase()
        .required()
        .test('email', ({ value }) => `“${value}” is not a valid email address`, (v) => isEmail(v)),
    )
    .max(MAX_RECIPIENTS, `Add at most ${MAX_RECIPIENTS} addresses`)
    .default([])
    .transform((v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().toLowerCase()).filter(Boolean))] : []))
    .when('enabled', {
      is: true,
      then: (s) =>
        s.test('someone', 'Add at least one recipient, or turn on the confirmation to the visitor', function (list) {
          return (list?.length ?? 0) > 0 || this.parent.confirmSubmitter === true;
        }),
    }),
  /** Reply-To of the team notification = the visitor's address. */
  replyToSubmitter: yup.boolean().default(true),
  /** Also send a short thank-you to the address the visitor typed. */
  confirmSubmitter: yup.boolean().default(false),
  confirmSubject: yup.string().trim().max(150, 'Keep it under 150 characters').default(DEFAULT_CONFIRM_SUBJECT)
    .when('confirmSubmitter', { is: true, then: (s) => s.required('Add a subject for the confirmation') }),
  confirmMessage: yup.string().trim().max(1000, 'Keep it under 1000 characters').default(DEFAULT_CONFIRM_MESSAGE)
    .when('confirmSubmitter', { is: true, then: (s) => s.required('Add the message the visitor will read') }),
});
export type FormSettings = yup.InferType<typeof formSettingsSchema>;

export const FORM_SETTING_DEFAULTS: FormSettings = formSettingsSchema.cast({}) as FormSettings;

/** The saved settings, or the General-settings values they replace when never saved. */
export function resolveFormSettings(doc: Awaited<ReturnType<typeof getSettingsDoc>>): FormSettings {
  const stored = doc.forms as Partial<FormSettings> | null | undefined;
  if (stored && typeof stored === 'object') {
    try {
      return formSettingsSchema.cast(stored, { stripUnknown: true }) as FormSettings;
    } catch {
      /* fall through to the defaults */
    }
  }
  const adminEmail = (doc.general?.adminEmail ?? '').trim().toLowerCase();
  return {
    ...FORM_SETTING_DEFAULTS,
    enabled: doc.general?.notifyOnSubmission ?? true,
    recipients: isEmail(adminEmail) ? [adminEmail] : [],
  };
}

export async function loadFormSettings(): Promise<FormSettings> {
  return resolveFormSettings(await getSettingsDoc());
}

/** The visitor's address: the first field named like "email" whose value is a plain address. */
export function submitterEmail(fields: Record<string, string>): string | undefined {
  for (const [key, value] of Object.entries(fields)) {
    const v = value.trim().toLowerCase();
    if (/e-?mail/i.test(key) && isEmail(v)) return v;
  }
  return undefined;
}
