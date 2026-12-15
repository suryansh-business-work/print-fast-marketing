import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, CircularProgress, Stack, TextField } from '@mui/material';
import AuthLayout from '../../layout/AuthLayout';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import LoadingScreen from '../../components/LoadingScreen';
import { api, ApiError, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import type { AdminUser } from '../../types';
import { applyServerErrors, confirmRule, FORM_MODES, passwordRule } from '../../utils/forms';

const schema = yup.object({
  name: yup.string().trim().required('Your name is required').max(80, 'Keep it under 80 characters'),
  password: passwordRule,
  confirm: confirmRule('password'),
});
type Values = yup.InferType<typeof schema>;

export default function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [invite, setInvite] = useState<{ email: string; name: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(token ? null : 'This invite link is missing its token.');
  const [loading, setLoading] = useState(!!token);
  const [error, setError] = useState<string | null>(null);

  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { name: '', password: '', confirm: '' },
  });

  useEffect(() => {
    if (!token) return;
    let active = true;
    api
      .get<{ email: string; name: string }>(`/auth/invite/${encodeURIComponent(token)}`)
      .then((data) => {
        if (!active) return;
        setInvite(data);
        reset({ name: data.name || '', password: '', confirm: '' });
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
          setLoadError('This invite has expired or was already used. Ask the owner to resend it.');
        } else {
          setLoadError(errorMessage(err));
        }
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [token, reset]);

  const onSubmit = async (values: Values) => {
    setError(null);
    try {
      const { user } = await api.post<{ user: AdminUser }>('/auth/accept-invite', { token, name: values.name.trim(), password: values.password });
      setUser(user);
      navigate('/', { replace: true });
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['name', 'password'])) setError(errorMessage(err));
    }
  };

  return (
    <AuthLayout title="Accept your invitation" subtitle="Set your name and a password to activate your admin account.">
      {loading ? (
        <LoadingScreen />
      ) : loadError ? (
        <Stack spacing={2}>
          <Alert severity="error">{loadError}</Alert>
          <Button component={RouterLink} to="/login" variant="contained">
            Go to sign in
          </Button>
        </Stack>
      ) : (
        <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2.25}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Email" value={invite?.email ?? ''} disabled fullWidth />
            <FormTextField control={control} name="name" label="Full name" autoComplete="name" autoFocus />
            <PasswordField control={control} name="password" label="Password" autoComplete="new-password" helperText="At least 8 characters with a letter and a number" />
            <PasswordField control={control} name="confirm" label="Confirm password" autoComplete="new-password" />
            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={formState.isSubmitting}
              startIcon={formState.isSubmitting ? <CircularProgress size={18} color="inherit" /> : undefined}
            >
              Activate account
            </Button>
          </Stack>
        </Box>
      )}
    </AuthLayout>
  );
}
