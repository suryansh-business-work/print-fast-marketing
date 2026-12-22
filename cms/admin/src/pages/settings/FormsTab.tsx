import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, CircularProgress, Collapse, Link, Stack, Typography } from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import FormTextField from '../../components/FormTextField';
import ChipListField from '../../components/ChipListField';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { FormMailSettings } from '../../types';
import { FORM_MODES } from '../../utils/forms';
import { useFeatures } from '../../features/FeaturesContext';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors } from './seo/seoSettingsForm';

// Server: cms/server/src/lib/formSettings.ts (same rules), routes/settings.ts (/settings/forms).
const MAX_RECIPIENTS = 10;
const EMAIL = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]{2,}$/;
const isEmail = (v: string) => v.length <= 254 && EMAIL.test(v);

const DEFAULT_SUBJECT = 'We received your message';
const DEFAULT_MESSAGE =
  'Thanks for getting in touch with PrintFast. We’ve received your message and a member of our team will reply shortly.';

const schema: yup.ObjectSchema<FormMailSettings> = yup.object({
  enabled: yup.boolean().defined(),
  recipients: yup
    .array(yup.string().trim().required().test('email', ({ value }) => `“${value}” is not a valid email address`, (v) => isEmail(v.toLowerCase())))
    .max(MAX_RECIPIENTS, `Add at most ${MAX_RECIPIENTS} addresses`)
    .defined()
    .test('someone', 'Add at least one recipient, or turn on the confirmation to the visitor', function (list) {
      if (!this.parent.enabled) return true;
      return (list?.length ?? 0) > 0 || this.parent.confirmSubmitter === true;
    }),
  replyToSubmitter: yup.boolean().defined(),
  confirmSubmitter: yup.boolean().defined(),
  confirmSubject: yup
    .string()
    .trim()
    .max(150, 'Keep it under 150 characters')
    .defined()
    .test('subject', 'Add a subject for the confirmation', function (v) {
      return !(this.parent.enabled && this.parent.confirmSubmitter) || !!v;
    }),
  confirmMessage: yup
    .string()
    .trim()
    .max(1000, 'Keep it under 1000 characters')
    .defined()
    .test('message', 'Add the message the visitor will read', function (v) {
      return !(this.parent.enabled && this.parent.confirmSubmitter) || !!v;
    }),
});

interface FormsResponse {
  forms: FormMailSettings;
  smtpConfigured: boolean;
}

const tidy = (v: FormMailSettings): FormMailSettings => ({
  ...v,
  recipients: [...new Set(v.recipients.map((r) => r.trim().toLowerCase()).filter(Boolean))],
  confirmSubject: v.confirmSubject.trim(),
  confirmMessage: v.confirmMessage.trim(),
});

export default function FormsTab() {
  const { on: flag } = useFeatures();
  const recipientsOn = flag('forms.notifications.recipients');
  const replyToOn = flag('forms.notifications.replyTo');
  const confirmOn = flag('forms.notifications.visitorConfirm');
  const testOn = flag('forms.notifications.test');
  const notify = useNotify();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [smtpConfigured, setSmtpConfigured] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const { control, handleSubmit, reset, trigger, setError: setFieldError, getFieldState, formState } = useForm<FormMailSettings>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<FormMailSettings>,
    defaultValues: { enabled: true, recipients: [], replyToSubmitter: true, confirmSubmitter: false, confirmSubject: DEFAULT_SUBJECT, confirmMessage: DEFAULT_MESSAGE },
  });

  useEffect(() => {
    api
      .get<FormsResponse>('/settings/forms')
      .then((r) => {
        reset(r.forms);
        setSmtpConfigured(r.smtpConfigured);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoaded(true));
  }, [reset]);

  const enabled = useWatch({ control, name: 'enabled' });
  const confirm = useWatch({ control, name: 'confirmSubmitter' });
  const recipientCount = useWatch({ control, name: 'recipients' })?.length ?? 0;

  // "Someone must get the mail" depends on the switches, so re-check it when they change.
  useEffect(() => {
    if (getFieldState('recipients').error) void trigger('recipients');
  }, [enabled, confirm, getFieldState, trigger]);

  const onSubmit = async (values: FormMailSettings) => {
    setError(null);
    try {
      const r = await api.put<FormsResponse>('/settings/forms', tidy(values));
      reset(r.forms);
      setSmtpConfigured(r.smtpConfigured);
      setTestResult(null);
      notify('Form submission settings saved');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  };

  const sendTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const r = await api.post<{ ok: true; sentTo: string[] }>('/settings/forms/test', {});
      setTestResult({ ok: true, message: `Test notification sent to ${r.sentTo.join(', ')}.` });
    } catch (err) {
      setTestResult({ ok: false, message: errorMessage(err, 'Sending failed.') });
    } finally {
      setTesting(false);
    }
  };

  if (!loaded) return <LoadingScreen />;
  if (error && !formState.defaultValues?.recipients) return <Alert severity="error">{error}</Alert>;

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)} sx={{ maxWidth: 860 }}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}
        {enabled && !smtpConfigured && (
          <Alert severity="warning">
            Email (SMTP) isn’t set up yet, so no form emails can be sent. Set it up under{' '}
            <Link component={RouterLink} to="/settings/smtp">
              Email (SMTP)
            </Link>
            .
          </Alert>
        )}

        <SettingsSection
          id="forms-notify"
          title="Email notifications"
          description="Choose whether a new form submission is emailed, and to whom. Every submission is always saved under Form submissions, whatever you pick here."
        >
          <Stack spacing={2.5}>
            <SwitchRow
              control={control}
              name="enabled"
              title="Send an email for every new form submission"
              description="Turn this off to stop all form emails, including the confirmation to the visitor."
            />
            <Collapse in={enabled} unmountOnExit>
              <Stack spacing={2.5}>
                {recipientsOn && (
                <ChipListField
                  control={control}
                  name="recipients"
                  label="Send a copy to"
                  placeholder="name@company.com"
                  max={MAX_RECIPIENTS}
                  check={(v) => (isEmail(v.toLowerCase()) ? undefined : 'Enter a valid email address')}
                  helperText={`Your team's addresses. Type one and press Enter or comma, or paste several. Up to ${MAX_RECIPIENTS}.`}
                />
                )}
                {replyToOn && (
                <SwitchRow
                  control={control}
                  name="replyToSubmitter"
                  title="Replies go to the visitor"
                  description="When your team presses Reply, the message is addressed to the person who filled in the form. Needs an email field in the form."
                />
                )}
                {testOn && (
                <Box>
                  <Button
                    variant="outlined"
                    color="secondary"
                    onClick={sendTest}
                    disabled={testing || formState.isDirty || recipientCount === 0}
                    startIcon={testing ? <CircularProgress size={16} color="inherit" /> : <SendOutlinedIcon />}
                  >
                    Send a test notification
                  </Button>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                    {formState.isDirty ? 'Save your changes first. The test uses the saved recipients.' : 'Sends a sample email to the saved recipients.'}
                  </Typography>
                  {testResult && (
                    <Alert severity={testResult.ok ? 'success' : 'error'} sx={{ mt: 1.5, wordBreak: 'break-word' }}>
                      {testResult.message}
                    </Alert>
                  )}
                </Box>
                )}
              </Stack>
            </Collapse>
          </Stack>
        </SettingsSection>

        <Collapse in={enabled && confirmOn} unmountOnExit>
          <SettingsSection
            id="forms-confirm"
            title="Confirmation to the visitor"
            description="An optional thank-you sent to the person who submitted the form, so they know it arrived."
          >
            <Stack spacing={2.5}>
              <SwitchRow
                control={control}
                name="confirmSubmitter"
                title="Also email the person who submitted the form"
                description="Sent to the email address they typed into the form. If the form has no email field, nothing is sent. Their answers are not repeated in this email."
              />
              <Collapse in={confirm} unmountOnExit>
                <Stack spacing={2.5}>
                  <FormTextField control={control} name="confirmSubject" label="Subject" counter={150} />
                  <FormTextField control={control} name="confirmMessage" label="Message" multiline minRows={4} counter={1000} helperText="Plain text. Line breaks are kept." />
                </Stack>
              </Collapse>
            </Stack>
          </SettingsSection>
        </Collapse>

        <Box>
          <Button
            type="submit"
            variant="contained"
            disabled={formState.isSubmitting || !formState.isDirty}
            startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Save changes
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}
