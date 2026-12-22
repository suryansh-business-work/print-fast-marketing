import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, Card, CardContent, CircularProgress, Link, Stack, Typography } from '@mui/material';
import FormTextField from '../../components/FormTextField';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { Settings } from '../../types';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';

type Values = Settings['general'];

const schema: yup.ObjectSchema<Values> = yup.object({
  siteName: yup.string().trim().required('Site name is required').max(100, 'Keep it under 100 characters'),
  adminEmail: yup.string().trim().required('Admin email is required').email('Enter a valid email address'),
});

export default function GeneralTab() {
  const notify = useNotify();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { siteName: '', adminEmail: '' },
  });

  useEffect(() => {
    api
      .get<{ settings: Settings }>('/settings')
      .then(({ settings }) => reset(settings.general))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoaded(true));
  }, [reset]);

  const onSubmit = async (values: Values) => {
    setError(null);
    try {
      const { settings } = await api.put<{ settings: Settings }>('/settings/general', { ...values, siteName: values.siteName.trim(), adminEmail: values.adminEmail.trim() });
      reset(settings.general);
      notify('General settings saved');
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['siteName', 'adminEmail'])) setError(errorMessage(err));
    }
  };

  if (!loaded) return <LoadingScreen />;

  return (
    <Card sx={{ maxWidth: 760 }}>
      <CardContent sx={{ p: 3 }}>
        <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2.5}>
            <Typography variant="h6">General</Typography>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="siteName" label="Site name" />
            <FormTextField
              control={control}
              name="adminEmail"
              label="Admin email"
              type="email"
              helperText={
                <>
                  Sign-in credentials and password links are sent here. Who gets form emails is set under{' '}
                  <Link component={RouterLink} to="/settings/forms">
                    Form submissions
                  </Link>
                  .
                </>
              }
            />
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
      </CardContent>
    </Card>
  );
}
