import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from '@mui/material';
import FormTextField from '../../components/FormTextField';
import { errorMessage } from '../../api/client';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';

const schema = yup.object({
  name: yup
    .string()
    .trim()
    .required('Name is required')
    .max(80, 'Keep the name under 80 characters')
    .test('chars', 'Names cannot contain / \\ : * ? " < > |', (v) => !v || !/[/\\:*?"<>|]/.test(v)),
});

/** Small dialog for "New folder" and "Rename". onSubmit may throw an ApiError with details.name. */
export default function NameDialog({
  open,
  title,
  label,
  submitLabel,
  initial = '',
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  label: string;
  submitLabel: string;
  initial?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<unknown>;
}) {
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<{ name: string }>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { name: initial },
  });

  useEffect(() => {
    if (open) {
      setError(null);
      reset({ name: initial });
    }
  }, [open, initial, reset]);

  const submit = handleSubmit(async ({ name }) => {
    setError(null);
    try {
      await onSubmit(name.trim());
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['name'])) setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <Box component="form" noValidate onSubmit={submit}>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField
              control={control}
              name="name"
              label={label}
              required
              autoFocus
              counter={80}
              onFocus={(e) => {
                // Select the name without the extension, like a desktop file manager.
                const v = e.target.value;
                const dot = v.lastIndexOf('.');
                if ('setSelectionRange' in e.target) (e.target as HTMLInputElement).setSelectionRange(0, dot > 0 ? dot : v.length);
              }}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {submitLabel}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
