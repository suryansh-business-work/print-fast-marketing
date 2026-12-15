import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, CircularProgress, Link, Stack } from '@mui/material';
import AuthLayout from '../../layout/AuthLayout';
import PasswordField from '../../components/PasswordField';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, confirmRule, FORM_MODES, passwordRule } from '../../utils/forms';

const schema = yup.object({ password: passwordRule, confirm: confirmRule('password') });
type Values = yup.InferType<typeof schema>;

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { password: '', confirm: '' },
  });

  const onSubmit = async ({ password }: Values) => {
    setError(null);
    try {
      await api.post('/auth/reset-password', { token, password });
      setDone(true);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['password'])) setError(errorMessage(err, 'Could not reset the password. The link may have expired.'));
    }
  };

  return (
    <AuthLayout title="Set a new password" subtitle="At least 8 characters, with a letter and a number.">
      {!token ? (
        <Stack spacing={2}>
          <Alert severity="error">This reset link is missing its token. Request a new one.</Alert>
          <Button component={RouterLink} to="/forgot-password" variant="contained">
            Request a new link
          </Button>
        </Stack>
      ) : done ? (
        <Stack spacing={2}>
          <Alert severity="success">Your password has been updated. You can sign in now.</Alert>
          <Button component={RouterLink} to="/login" variant="contained">
            Go to sign in
          </Button>
        </Stack>
      ) : (
        <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2.25}>
            {error && <Alert severity="error">{error}</Alert>}
            <PasswordField control={control} name="password" label="New password" autoComplete="new-password" autoFocus />
            <PasswordField control={control} name="confirm" label="Confirm password" autoComplete="new-password" />
            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={formState.isSubmitting}
              startIcon={formState.isSubmitting ? <CircularProgress size={18} color="inherit" /> : undefined}
            >
              Update password
            </Button>
            <Link component={RouterLink} to="/login" underline="hover" sx={{ textAlign: 'center', fontWeight: 600, fontSize: 14 }}>
              Back to sign in
            </Link>
          </Stack>
        </Box>
      )}
    </AuthLayout>
  );
}
