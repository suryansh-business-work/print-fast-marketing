import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, CircularProgress, Link, Stack } from '@mui/material';
import AuthLayout from '../../layout/AuthLayout';
import FormTextField from '../../components/FormTextField';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, emailRule, FORM_MODES } from '../../utils/forms';

const schema = yup.object({ email: emailRule });
type Values = yup.InferType<typeof schema>;

export default function ForgotPasswordPage() {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { email: '' },
  });

  const onSubmit = async ({ email }: Values) => {
    setError(null);
    try {
      await api.post('/auth/forgot-password', { email: email.trim() });
      setDone(email.trim());
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['email'])) setError(errorMessage(err));
    }
  };

  return (
    <AuthLayout title="Forgot password" subtitle="Enter your account email and we will send you a reset link.">
      {done ? (
        <Stack spacing={2.5}>
          <Alert severity="success">If an account exists for {done}, a password reset link is on its way. Check your inbox (and spam folder).</Alert>
          <Button component={RouterLink} to="/login" variant="contained">
            Back to sign in
          </Button>
        </Stack>
      ) : (
        <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2.25}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="email" label="Email" type="email" autoComplete="username" autoFocus />
            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={formState.isSubmitting}
              startIcon={formState.isSubmitting ? <CircularProgress size={18} color="inherit" /> : undefined}
            >
              Send reset link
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
