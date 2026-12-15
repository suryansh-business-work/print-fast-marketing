import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, Card, CardContent, CircularProgress, FormControlLabel, Grid, Stack, Switch, Typography } from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { Settings, SmtpInput } from '../../types';
import { applyServerErrors, emailRule, FORM_MODES } from '../../utils/forms';

interface Values {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
}

const schema: yup.ObjectSchema<Values> = yup.object({
  host: yup.string().trim().required('SMTP host is required'),
  port: yup
    .number()
    .typeError('Port must be a number')
    .required('Port is required')
    .integer('Port must be a whole number')
    .min(1, 'Port must be between 1 and 65535')
    .max(65535, 'Port must be between 1 and 65535'),
  secure: yup.boolean().defined(),
  user: yup.string().trim().defined(),
  pass: yup.string().defined(),
  fromName: yup.string().trim().defined().max(100, 'Keep it under 100 characters'),
  fromEmail: yup.string().trim().required('From email is required').email('Enter a valid email address'),
});

const testSchema = yup.object({ to: emailRule });
type TestValues = yup.InferType<typeof testSchema>;

function toValues(s: Settings['smtp']): Values {
  return { host: s.host ?? '', port: s.port || 587, secure: !!s.secure, user: s.user ?? '', pass: '', fromName: s.fromName ?? '', fromEmail: s.fromEmail ?? '' };
}

export default function SmtpTab() {
  const notify = useNotify();
  const [loaded, setLoaded] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const { control, handleSubmit, reset, setError: setFieldError, setValue, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: toValues({ host: '', port: 587, secure: false, user: '', hasPassword: false, fromName: '', fromEmail: '' }),
  });

  const testForm = useForm<TestValues>({ ...FORM_MODES, resolver: yupResolver(testSchema), defaultValues: { to: '' } });

  useEffect(() => {
    api
      .get<{ settings: Settings }>('/settings')
      .then(({ settings }) => {
        reset(toValues(settings.smtp));
        setHasPassword(settings.smtp.hasPassword);
        testForm.reset({ to: settings.general.adminEmail || '' });
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reset]);

  const onSubmit = async (values: Values) => {
    setError(null);
    const body: SmtpInput = {
      host: values.host.trim(),
      port: Number(values.port),
      secure: values.secure,
      user: values.user.trim(),
      fromName: values.fromName.trim(),
      fromEmail: values.fromEmail.trim(),
    };
    if (values.pass) body.pass = values.pass;
    try {
      const { settings } = await api.put<{ settings: Settings }>('/settings/smtp', body);
      reset(toValues(settings.smtp));
      setHasPassword(settings.smtp.hasPassword);
      notify('SMTP settings saved');
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['host', 'port', 'secure', 'user', 'pass', 'fromName', 'fromEmail'])) setError(errorMessage(err));
    }
  };

  const onTest = async ({ to }: TestValues) => {
    setTestResult(null);
    try {
      const res = await api.post<{ ok: true; messageId?: string }>('/settings/smtp/test', { to: to.trim() });
      setTestResult({ ok: true, message: `Test email sent to ${to.trim()}${res?.messageId ? ` (message id ${res.messageId})` : ''}.` });
    } catch (err) {
      if (!applyServerErrors(err, testForm.setError, ['to'])) setTestResult({ ok: false, message: errorMessage(err, 'Sending failed.') });
    }
  };

  if (!loaded) return <LoadingScreen />;

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, lg: 7 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
              <Stack spacing={2.5}>
                <Box>
                  <Typography variant="h6">SMTP server</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Used for credential emails, password resets, invites and submission notifications.
                  </Typography>
                </Box>
                {error && <Alert severity="error">{error}</Alert>}
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 8 }}>
                    <FormTextField control={control} name="host" label="Host" placeholder="smtp.example.com" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <FormTextField control={control} name="port" label="Port" type="number" numeric />
                  </Grid>
                </Grid>
                <Controller
                  control={control}
                  name="secure"
                  render={({ field }) => (
                    <FormControlLabel
                      control={
                        <Switch
                          checked={!!field.value}
                          onChange={(e) => {
                            field.onChange(e.target.checked);
                            if (!formState.dirtyFields.port) setValue('port', e.target.checked ? 465 : 587, { shouldDirty: true });
                          }}
                        />
                      }
                      label={
                        <Box>
                          <Typography sx={{ fontWeight: 600 }}>Secure connection (TLS)</Typography>
                          <Typography variant="body2" color="text.secondary">
                            On for implicit TLS (usually port 465). Off uses STARTTLS (usually 587).
                          </Typography>
                        </Box>
                      }
                    />
                  )}
                />
                <FormTextField control={control} name="user" label="Username" autoComplete="off" />
                <PasswordField
                  control={control}
                  name="pass"
                  label="Password"
                  autoComplete="new-password"
                  placeholder={hasPassword ? '••••••••' : ''}
                  helperText={
                    hasPassword ? (
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, color: 'success.dark' }}>
                        <CheckCircleOutlineIcon sx={{ fontSize: 16 }} aria-hidden />
                        Password saved — leave blank to keep it.
                      </Box>
                    ) : (
                      'No password saved yet.'
                    )
                  }
                />
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="fromName" label="From name" placeholder="PrintFast" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="fromEmail" label="From email" type="email" placeholder="no-reply@print-fast.com" />
                  </Grid>
                </Grid>
                <Box>
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={formState.isSubmitting || !formState.isDirty}
                    startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
                  >
                    Save SMTP settings
                  </Button>
                </Box>
              </Stack>
            </Box>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, lg: 5 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Box component="form" noValidate onSubmit={testForm.handleSubmit(onTest)}>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="h6">Send a test email</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Uses the saved settings, so save any changes first.
                  </Typography>
                </Box>
                <FormTextField control={testForm.control} name="to" label="Send to" type="email" />
                <Box>
                  <Button
                    type="submit"
                    variant="outlined"
                    color="secondary"
                    disabled={testForm.formState.isSubmitting}
                    startIcon={testForm.formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : <SendOutlinedIcon />}
                  >
                    Send test email
                  </Button>
                </Box>
                {testResult && (
                  <Alert severity={testResult.ok ? 'success' : 'error'} sx={{ wordBreak: 'break-word' }}>
                    {testResult.ok ? testResult.message : <>SMTP error: {testResult.message}</>}
                  </Alert>
                )}
              </Stack>
            </Box>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  );
}
