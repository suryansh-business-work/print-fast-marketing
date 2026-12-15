import { useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, CircularProgress, Divider, Link, Stack, Typography } from '@mui/material';
import MailOutlineIcon from '@mui/icons-material/MailOutlineOutlined';
import AuthLayout from '../../layout/AuthLayout';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import { useAuth } from '../../auth/AuthContext';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, emailRule, FORM_MODES } from '../../utils/forms';

const schema = yup.object({
  email: emailRule,
  password: yup.string().required('Password is required'),
});
type Values = yup.InferType<typeof schema>;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/';
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ ok: boolean; message: string } | null>(null);

  const { control, handleSubmit, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: Values) => {
    setError(null);
    try {
      await login(values.email.trim(), values.password);
      navigate(from, { replace: true });
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['email', 'password'])) setError(errorMessage(err, 'Sign in failed.'));
    }
  };

  const sendCredentials = async () => {
    setSending(true);
    setSent(null);
    try {
      const { sentTo } = await api.post<{ sentTo: string }>('/auth/send-credentials');
      setSent({ ok: true, message: `Login details and a set-password link were sent to ${sentTo}. The link is valid for 1 hour.` });
    } catch (err) {
      setSent({ ok: false, message: errorMessage(err, 'Could not send the credentials email.') });
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back to the PrintFast content manager.">
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <Stack spacing={2.25}>
          {error && <Alert severity="error">{error}</Alert>}
          <FormTextField control={control} name="email" label="Email" type="email" autoComplete="username" autoFocus />
          <PasswordField control={control} name="password" label="Password" autoComplete="current-password" />
          <Box sx={{ textAlign: 'right', mt: '-6px !important' }}>
            <Link component={RouterLink} to="/forgot-password" underline="hover" sx={{ fontSize: 14, fontWeight: 600 }}>
              Forgot password?
            </Link>
          </Box>
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={formState.isSubmitting}
            startIcon={formState.isSubmitting ? <CircularProgress size={18} color="inherit" /> : undefined}
          >
            Sign in
          </Button>
        </Stack>
      </Box>

      <Divider sx={{ my: 3 }}>
        <Typography variant="caption" color="text.secondary">
          OR
        </Typography>
      </Divider>

      <Stack spacing={1.5}>
        <Button
          variant="outlined"
          color="secondary"
          size="large"
          onClick={sendCredentials}
          disabled={sending}
          startIcon={sending ? <CircularProgress size={18} color="inherit" /> : <MailOutlineIcon />}
        >
          Send credentials to admin email
        </Button>
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
          Emails the owner login and a one-time set-password link to the admin email in Settings.
        </Typography>
        {sent && <Alert severity={sent.ok ? 'success' : 'error'}>{sent.message}</Alert>}
      </Stack>
    </AuthLayout>
  );
}
