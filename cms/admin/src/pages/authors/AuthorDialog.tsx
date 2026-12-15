import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Grid, Stack, Typography } from '@mui/material';
import FormTextField from '../../components/FormTextField';
import ImageField from '../../components/ImageField';
import { api, errorMessage } from '../../api/client';
import type { Author } from '../../types';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { AUTHOR_FIELDS, authorSchema, authorToValues, emptyAuthor, valuesToInput, type AuthorValues } from './authorForm';

/** Create or edit an author. Used by the Authors page and the post editor's "create new author". */
export default function AuthorDialog({
  open,
  author,
  initialName = '',
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null = create */
  author: Author | null;
  initialName?: string;
  onClose: () => void;
  onSaved: (author: Author, created: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<AuthorValues>({
    ...FORM_MODES,
    resolver: yupResolver(authorSchema),
    defaultValues: emptyAuthor(),
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(author ? authorToValues(author) : emptyAuthor(initialName));
  }, [open, author, initialName, reset]);

  const save = handleSubmit(async (v) => {
    setError(null);
    try {
      const body = valuesToInput(v);
      const res = author ? await api.put<{ author: Author }>(`/authors/${author.id}`, body) : await api.post<{ author: Author }>('/authors', body);
      onSaved(res.author, !author);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, AUTHOR_FIELDS)) setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="md" fullWidth scroll="paper" aria-labelledby="author-dialog-title">
      <Box component="form" noValidate onSubmit={(e) => { e.stopPropagation(); void save(e); }} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <DialogTitle id="author-dialog-title">{author ? `Edit ${author.name}` : 'New author'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <ImageField control={control} name="avatar" label="Photo (optional)" aspectRatio="1 / 1" compact />
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Square, at least 400 × 400 px.
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 8 }}>
                <Stack spacing={2.5}>
                  <FormTextField control={control} name="name" label="Name" required autoFocus counter={80} />
                  <FormTextField control={control} name="role" label="Role (optional)" counter={80} placeholder="e.g. Print specialist" />
                  <FormTextField
                    control={control}
                    name="slug"
                    label="URL name (optional)"
                    placeholder="Made from the name"
                    helperText="Used in the author's page address"
                  />
                </Stack>
              </Grid>
            </Grid>
            <FormTextField control={control} name="bio" label="Bio (optional)" multiline minRows={3} counter={1000} />
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="email" label="Email (optional)" type="email" autoComplete="off" helperText="Not shown on the website" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="website" label="Website (optional)" type="url" placeholder="https://" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="social.linkedin" label="LinkedIn (optional)" type="url" placeholder="https://www.linkedin.com/in/…" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="social.twitter" label="X / Twitter (optional)" type="url" placeholder="https://x.com/…" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="social.facebook" label="Facebook (optional)" type="url" placeholder="https://www.facebook.com/…" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="social.instagram" label="Instagram (optional)" type="url" placeholder="https://www.instagram.com/…" />
              </Grid>
            </Grid>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button color="inherit" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {author ? 'Save' : 'Add author'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
