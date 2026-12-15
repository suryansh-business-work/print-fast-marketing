import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, Card, CardContent, CircularProgress, Grid, Stack, TextField, Typography } from '@mui/material';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import type { AdminUser } from '../../types';
import { applyServerErrors, confirmRule, FORM_MODES, passwordRule } from '../../utils/forms';

const nameSchema = yup.object({ name: yup.string().trim().required('Name is required').max(80, 'Keep it under 80 characters') });
type NameValues = yup.InferType<typeof nameSchema>;

const passwordSchema = yup.object({
  currentPassword: yup.string().required('Enter your current password'),
  newPassword: passwordRule.notOneOf([yup.ref('currentPassword')], 'Choose a password different from the current one'),
  confirm: confirmRule('newPassword'),
});
type PasswordValues = yup.InferType<typeof passwordSchema>;

export default function ProfileTab() {
  const { user, setUser } = useAuth();
  const notify = useNotify();
  const [nameError, setNameError] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  const nameForm = useForm<NameValues>({ ...FORM_MODES, resolver: yupResolver(nameSchema), defaultValues: { name: user?.name ?? '' } });
  const pwForm = useForm<PasswordValues>({
    ...FORM_MODES,
    resolver: yupResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
  });

  const saveName = async ({ name }: NameValues) => {
    setNameError(null);
    try {
      const { user: updated } = await api.patch<{ user: AdminUser }>('/auth/profile', { name: name.trim() });
      setUser(updated);
      nameForm.reset({ name: updated.name });
      notify('Profile updated');
    } catch (err) {
      if (!applyServerErrors(err, nameForm.setError, ['name'])) setNameError(errorMessage(err));
    }
  };

  const savePassword = async ({ currentPassword, newPassword }: PasswordValues) => {
    setPwError(null);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      pwForm.reset();
      notify('Password changed');
    } catch (err) {
      if (!applyServerErrors(err, pwForm.setError, ['currentPassword', 'newPassword'])) setPwError(errorMessage(err));
    }
  };

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 6 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent sx={{ p: 3 }}>
            <Box component="form" noValidate onSubmit={nameForm.handleSubmit(saveName)}>
              <Stack spacing={2.25}>
                <Typography variant="h6">Your details</Typography>
                {nameError && <Alert severity="error">{nameError}</Alert>}
                <TextField label="Email" value={user?.email ?? ''} disabled fullWidth helperText="Ask the owner if your email needs to change." />
                <FormTextField control={nameForm.control} name="name" label="Name" autoComplete="name" />
                <Box>
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={nameForm.formState.isSubmitting || !nameForm.formState.isDirty}
                    startIcon={nameForm.formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
                  >
                    Save name
                  </Button>
                </Box>
              </Stack>
            </Box>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent sx={{ p: 3 }}>
            <Box component="form" noValidate onSubmit={pwForm.handleSubmit(savePassword)}>
              <Stack spacing={2.25}>
                <Typography variant="h6">Change password</Typography>
                {pwError && <Alert severity="error">{pwError}</Alert>}
                <PasswordField control={pwForm.control} name="currentPassword" label="Current password" autoComplete="current-password" />
                <PasswordField control={pwForm.control} name="newPassword" label="New password" autoComplete="new-password" helperText="At least 8 characters with a letter and a number" />
                <PasswordField control={pwForm.control} name="confirm" label="Confirm new password" autoComplete="new-password" />
                <Box>
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={pwForm.formState.isSubmitting}
                    startIcon={pwForm.formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
                  >
                    Change password
                  </Button>
                </Box>
              </Stack>
            </Box>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  );
}
