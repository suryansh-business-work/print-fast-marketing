import { useEffect, useState } from 'react';
import { Controller, useFieldArray, useForm, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import FormTextField from '../../components/FormTextField';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, ApiError, errorMessage } from '../../api/client';
import type { SnippetCategory, TrackingSettings, TrackingSnippet } from '../../types';
import { FORM_MODES } from '../../utils/forms';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors, deepTrim, mergeDefaults, newSnippetId, snippetSchema, TRACKING_DEFAULTS, trackingSchema } from './seo/seoSettingsForm';

const mono = '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';
const MAX_SNIPPETS = 30;

const CATEGORY_LABEL: Record<SnippetCategory, string> = { necessary: 'Necessary', analytics: 'Analytics', marketing: 'Marketing' };
const CATEGORY_COLOR: Record<SnippetCategory, 'default' | 'info' | 'secondary'> = { necessary: 'default', analytics: 'info', marketing: 'secondary' };
const PLACEMENT_LABEL = { head: 'In <head>', bodyEnd: 'End of <body>' } as const;

type IdKey = 'ga4Id' | 'gtmId' | 'googleAdsId' | 'metaPixelId' | 'openaiPixelId' | 'linkedinPartnerId';

const ID_FIELDS: { key: IdKey; label: string; placeholder: string; consent: string; hint: string }[] = [
  { key: 'ga4Id', label: 'Google Analytics 4 measurement ID', placeholder: 'G-XXXXXXXXXX', consent: 'Analytics', hint: 'Admin › Data streams › your web stream.' },
  { key: 'gtmId', label: 'Google Tag Manager container ID', placeholder: 'GTM-XXXXXXX', consent: 'Analytics or marketing', hint: 'Shown at the top of your GTM workspace.' },
  { key: 'googleAdsId', label: 'Google Ads tag ID', placeholder: 'AW-123456789', consent: 'Marketing', hint: 'Google Ads › Tools › Data manager › Google tag.' },
  { key: 'metaPixelId', label: 'Meta (Facebook) Pixel ID', placeholder: '123456789012345', consent: 'Marketing', hint: 'Events Manager › Data sources.' },
  { key: 'openaiPixelId', label: 'OpenAI Ads pixel ID', placeholder: 'Pixel ID from OpenAI Ads', consent: 'Marketing', hint: 'For ads shown in ChatGPT.' },
  { key: 'linkedinPartnerId', label: 'LinkedIn Insight Tag partner ID', placeholder: '1234567', consent: 'Marketing', hint: 'Campaign Manager › Analyze › Insight Tag.' },
];

const blankSnippet = (): TrackingSnippet => ({ id: newSnippetId(), name: '', category: 'marketing', placement: 'head', html: '', enabled: true });

function SnippetDialog({ open, initial, onClose, onSave }: { open: boolean; initial: TrackingSnippet | null; onClose: () => void; onSave: (s: TrackingSnippet) => void }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const isNew = !initial;
  const { control, handleSubmit, reset, formState } = useForm<TrackingSnippet>({
    ...FORM_MODES,
    resolver: yupResolver(snippetSchema) as unknown as Resolver<TrackingSnippet>,
    defaultValues: blankSnippet(),
  });

  useEffect(() => {
    if (open) reset(initial ?? blankSnippet());
  }, [open, initial, reset]);

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="md" fullWidth aria-labelledby="snippet-dialog-title">
      <Box
        component="form"
        noValidate
        onSubmit={(e) => {
          e.stopPropagation();
          void handleSubmit((v) => onSave({ ...v, name: v.name.trim(), html: v.html.trim() }))(e);
        }}
      >
        <DialogTitle id="snippet-dialog-title">{isNew ? 'Add a custom snippet' : 'Edit snippet'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <Alert severity="warning">Snippets run on every page of the live site. Only paste code from vendors you trust.</Alert>
            <FormTextField control={control} name="name" label="Name" required counter={80} placeholder="Hotjar, CallRail, chat widget…" autoFocus />
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="category" label="Cookie category" select helperText="It loads only after the visitor accepts this category.">
                  <MenuItem value="necessary">Necessary (always loads)</MenuItem>
                  <MenuItem value="analytics">Analytics</MenuItem>
                  <MenuItem value="marketing">Marketing</MenuItem>
                </FormTextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="placement" label="Placement" select helperText="Use what the vendor's instructions say.">
                  <MenuItem value="head">In &lt;head&gt;</MenuItem>
                  <MenuItem value="bodyEnd">End of &lt;body&gt;</MenuItem>
                </FormTextField>
              </Grid>
            </Grid>
            <FormTextField
              control={control}
              name="html"
              label="Code"
              required
              multiline
              minRows={8}
              maxRows={22}
              counter={20000}
              placeholder={'<script>\n  // paste the vendor snippet here\n</script>'}
              helperText="HTML as given by the vendor, including <script> tags."
              slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: mono, fontSize: 13 } } }}
            />
            <SwitchRow control={control} name="enabled" title="Enabled" description="Turn off to keep the snippet without loading it." />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting}>
            {isNew ? 'Add snippet' : 'Apply changes'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export default function TrackingTab() {
  const notify = useNotify();
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ index: number | null; snippet: TrackingSnippet | null } | null>(null);
  const [toDelete, setToDelete] = useState<number | null>(null);

  const { control, handleSubmit, reset, setError: setFieldError, getValues, formState } = useForm<TrackingSettings>({
    ...FORM_MODES,
    resolver: yupResolver(trackingSchema) as unknown as Resolver<TrackingSettings>,
    defaultValues: TRACKING_DEFAULTS,
  });
  const { isDirty, isSubmitting, errors } = formState;
  const { fields, append, update, remove, move } = useFieldArray<TrackingSettings, 'snippets', '_key'>({ control, name: 'snippets', keyName: '_key' });

  useEffect(() => {
    api
      .get<{ tracking: TrackingSettings }>('/settings/tracking')
      .then(({ tracking }) => reset(mergeDefaults(TRACKING_DEFAULTS, tracking)))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setError(errorMessage(err));
      })
      .finally(() => setLoaded(true));
  }, [reset]);

  const onSubmit = async (values: TrackingSettings) => {
    setError(null);
    try {
      const { tracking } = await api.put<{ tracking: TrackingSettings }>('/settings/tracking', deepTrim(values));
      reset(mergeDefaults(TRACKING_DEFAULTS, tracking));
      setMissing(false);
      notify('Tracking saved. The site picks it up within about a minute.');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err, 'Could not save the tracking settings'));
    }
  };

  if (!loaded) return <LoadingScreen />;

  const snippetErrors = (errors.snippets ?? []) as unknown as Array<Record<string, { message?: string }> | undefined>;

  return (
    <Stack spacing={3}>
      {missing && <Alert severity="warning">Tracking settings are not available on the server yet. You can fill them in; saving will work once the server is updated.</Alert>}
      <Alert severity="info">
        <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
          Every tag is written into the head of every page, on the server.
        </Typography>
        <Typography variant="body2">
          Google Analytics, Google Ads and Tag Manager are Google's standard tags in Consent Mode v2: they are in the page from the start but stay in
          "denied" mode (no cookies) until the visitor accepts their category in the site's cookie banner. Meta, OpenAI and LinkedIn are in the head too
          and only run once <strong>Marketing</strong> is accepted. Snippets marked <strong>Necessary</strong> always load. Changes reach every website,
          landing and blog page within about a minute, with no redeploy.
        </Typography>
      </Alert>

      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)} aria-label="Tracking and pixels">
        <Stack spacing={3}>
          {error && <Alert severity="error">{error}</Alert>}
          <SettingsSection id="tracking-ids" title="Tags & pixels" description="Paste only the ID. Leave a field empty to turn that tag off.">
            <Grid container spacing={2.5}>
              {ID_FIELDS.map((f) => (
                <Grid key={f.key} size={{ xs: 12, md: 6 }}>
                  <FormTextField
                    control={control}
                    name={f.key}
                    label={f.label}
                    placeholder={f.placeholder}
                    helperText={`${f.hint} Consent needed: ${f.consent}.`}
                    slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'characters', style: { fontFamily: mono } } }}
                  />
                </Grid>
              ))}
            </Grid>
          </SettingsSection>

          <SettingsSection
            id="tracking-snippets"
            title="Custom snippets"
            description="Other vendors' code: heatmaps, call tracking, chat widgets. They load in this order, and only after consent for their category."
          >
            <Alert severity="warning" sx={{ mb: 2 }}>
              Snippets run on the live site for every visitor. Only paste code from vendors you trust; a bad snippet can break pages or leak visitor data.
            </Alert>
            {typeof (errors.snippets as { message?: string } | undefined)?.message === 'string' && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {(errors.snippets as { message?: string }).message}
              </Alert>
            )}
            {fields.length > 0 && (
              <TableContainer tabIndex={0} role="region" aria-label="Custom snippets" sx={{ border: 1, borderColor: 'divider', borderRadius: 2, mb: 2 }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Snippet</TableCell>
                      <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Category</TableCell>
                      <TableCell>On</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {fields.map((s, i) => {
                      const rowError = snippetErrors[i] ? Object.values(snippetErrors[i]!).find((e) => e?.message)?.message : undefined;
                      return (
                        <TableRow key={s._key} hover>
                          <TableCell sx={{ maxWidth: { xs: 140, sm: 360 } }}>
                            <Typography sx={{ fontWeight: 600 }} noWrap>
                              {s.name}
                            </Typography>
                            <Typography variant="body2" color="text.secondary" noWrap>
                              {PLACEMENT_LABEL[s.placement]}
                              <Box component="span" sx={{ display: { sm: 'none' } }}>
                                {' · '}
                                {CATEGORY_LABEL[s.category]}
                              </Box>
                            </Typography>
                            {rowError && (
                              <Typography variant="body2" color="error.main">
                                {rowError}
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                            <Chip size="small" label={CATEGORY_LABEL[s.category]} color={CATEGORY_COLOR[s.category]} variant="outlined" />
                          </TableCell>
                          <TableCell>
                            <Controller
                              control={control}
                              name={`snippets.${i}.enabled`}
                              render={({ field }) => (
                                <Switch
                                  checked={!!field.value}
                                  onChange={(e) => field.onChange(e.target.checked)}
                                  slotProps={{ input: { 'aria-label': `Load ${s.name}` } }}
                                />
                              )}
                            />
                          </TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            <Tooltip title="Move up">
                              <span>
                                <IconButton size="small" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                                  <ArrowUpwardIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                            <Tooltip title="Move down">
                              <span>
                                <IconButton size="small" aria-label={`Move ${s.name} down`} disabled={i === fields.length - 1} onClick={() => move(i, i + 1)}>
                                  <ArrowDownwardIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                            <Tooltip title="Edit">
                              <IconButton size="small" aria-label={`Edit ${s.name}`} onClick={() => setEditing({ index: i, snippet: getValues(`snippets.${i}`) as TrackingSnippet })}>
                                <EditOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Delete">
                              <IconButton size="small" aria-label={`Delete ${s.name}`} onClick={() => setToDelete(i)} sx={{ '&:hover': { color: 'primary.main' } }}>
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
            {fields.length === 0 && (
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                No custom snippets.
              </Typography>
            )}
            <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setEditing({ index: null, snippet: null })} disabled={fields.length >= MAX_SNIPPETS}>
              Add snippet
            </Button>
            {fields.length >= MAX_SNIPPETS && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                You can have up to {MAX_SNIPPETS} snippets.
              </Typography>
            )}
          </SettingsSection>

          <Box
            sx={{
              position: 'sticky',
              bottom: 0,
              zIndex: 2,
              px: 2,
              py: 1.5,
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              bgcolor: 'background.paper',
              borderTop: 1,
              borderColor: 'divider',
              borderRadius: { sm: 2 },
              boxShadow: isDirty ? 3 : 0,
            }}
          >
            <Typography variant="body2" color={isDirty ? 'warning.main' : 'text.secondary'} sx={{ mr: 'auto' }} aria-live="polite">
              {isDirty ? 'You have unsaved changes.' : 'All changes saved.'}
            </Typography>
            <Button onClick={() => reset()} disabled={!isDirty || isSubmitting}>
              Discard
            </Button>
            <Button type="submit" variant="contained" disabled={!isDirty || isSubmitting} startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
              Save tracking
            </Button>
          </Box>
        </Stack>
      </Box>

      <SnippetDialog
        open={!!editing}
        initial={editing?.snippet ?? null}
        onClose={() => setEditing(null)}
        onSave={(snippet) => {
          if (editing?.index != null) update(editing.index, snippet);
          else append(snippet);
          setEditing(null);
          notify(editing?.index != null ? 'Snippet updated. Save tracking to publish it.' : 'Snippet added. Save tracking to publish it.');
        }}
      />
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete this snippet?"
        message={toDelete !== null ? `“${fields[toDelete]?.name ?? 'Snippet'}” is removed when you save.` : ''}
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete !== null) remove(toDelete);
          setToDelete(null);
        }}
      />
    </Stack>
  );
}
