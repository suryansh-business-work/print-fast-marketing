import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  AlertTitle,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid,
  Link,
  Slider,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import PowerOutlinedIcon from '@mui/icons-material/PowerOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import LoadingScreen from '../../components/LoadingScreen';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { formatDateTime, timeAgo } from '../../utils/format';
import { setAiStatus } from '../../components/ai/useAiReady';

/** GET /ai/settings (cms/server/src/routes/ai.ts). The key itself is never sent back. */
interface AiSettings {
  configured: boolean;
  keyHint: string;
  model: string;
  organization: string;
  project: string;
  baseUrl: string;
  temperature: number;
  testedAt: string | null;
  testOk: boolean;
  lastError: string;
  models: string[];
}

interface Values {
  apiKey: string;
  model: string;
  organization: string;
  project: string;
  baseUrl: string;
  temperature: number;
}

const DEFAULT_MODEL = 'gpt-4o-mini';
const SUGGESTED_MODELS = ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'];
const FIELDS = ['apiKey', 'model', 'organization', 'project', 'baseUrl', 'temperature'] as const;

const schema: yup.ObjectSchema<Values> = yup.object({
  apiKey: yup
    .string()
    .trim()
    .defined()
    .max(400, 'That key is too long')
    .test('key', 'An OpenAI key starts with "sk-"', (v) => !v || /^sk-[\w-]{10,}$/.test(v)),
  model: yup
    .string()
    .trim()
    .required('Pick a model')
    .max(100)
    .matches(/^[A-Za-z0-9._:\-/]+$/, 'Pick a valid model id'),
  organization: yup.string().trim().defined().test('org', 'An organization id looks like org-…', (v) => !v || /^org-[\w-]+$/.test(v)),
  project: yup.string().trim().defined().test('proj', 'A project id looks like proj_…', (v) => !v || /^proj_[\w-]+$/.test(v)),
  baseUrl: yup.string().trim().defined().test('url', 'Use a full https:// URL', (v) => !v || /^https:\/\/\S+$/i.test(v)),
  temperature: yup.number().typeError('Use a number from 0 to 2').min(0).max(2).required(),
});

const toValues = (s: AiSettings): Values => ({
  apiKey: '',
  model: s.model || DEFAULT_MODEL,
  organization: s.organization ?? '',
  project: s.project ?? '',
  baseUrl: s.baseUrl ?? '',
  temperature: typeof s.temperature === 'number' ? s.temperature : 0.7,
});

function ConnectionStatus({ s }: { s: AiSettings }) {
  if (!s.configured)
    return (
      <Alert severity="info">
        <AlertTitle>Not connected</AlertTitle>
        Save an OpenAI API key, then test the connection. The AI buttons in the blog and page editors stay disabled until the test passes.
      </Alert>
    );
  if (s.testOk)
    return (
      <Alert severity="success" icon={<CheckCircleOutlineIcon />}>
        <AlertTitle>Connected · tested {timeAgo(s.testedAt)}</AlertTitle>
        Model <strong>{s.model}</strong> answered on {formatDateTime(s.testedAt)}. AI writing is enabled.
      </Alert>
    );
  if (s.testedAt)
    return (
      <Alert severity="error">
        <AlertTitle>Connection test failed · {timeAgo(s.testedAt)}</AlertTitle>
        <Box sx={{ wordBreak: 'break-word' }}>{s.lastError || 'OpenAI did not accept the request.'}</Box>
      </Alert>
    );
  return (
    <Alert severity="warning">
      <AlertTitle>Not tested yet</AlertTitle>
      Run a connection test. AI writing is disabled until it passes.
    </Alert>
  );
}

export default function OpenAiTab() {
  const notify = useNotify();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema),
    defaultValues: { apiKey: '', model: DEFAULT_MODEL, organization: '', project: '', baseUrl: '', temperature: 0.7 },
  });

  const take = (s: AiSettings) => {
    setSettings(s);
    reset(toValues(s));
    setAiStatus({ ready: s.configured && s.testOk, configured: s.configured, model: s.model });
  };

  useEffect(() => {
    api
      .get<AiSettings>('/ai/settings')
      .then(take)
      .catch((err) => setLoadError(errorMessage(err, 'Could not load the OpenAI settings.')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      const body: Record<string, unknown> = {
        model: v.model.trim(),
        organization: v.organization.trim(),
        project: v.project.trim(),
        baseUrl: v.baseUrl.trim(),
        temperature: Number(v.temperature),
      };
      if (v.apiKey.trim()) body.apiKey = v.apiKey.trim();
      const s = await api.put<AiSettings>('/ai/settings', body);
      take(s);
      notify(s.testOk ? 'OpenAI settings saved' : 'OpenAI settings saved. Test the connection to turn AI writing on.');
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, FIELDS)) setError(errorMessage(err));
    }
  };

  const onTest = async () => {
    setTesting(true);
    setError(null);
    try {
      const r = await api.post<{ ok: boolean; error: string | null; settings: AiSettings }>('/ai/test');
      take(r.settings);
      notify(r.ok ? 'Connection works' : 'Connection test failed', r.ok ? 'success' : 'error');
    } catch (err) {
      setError(errorMessage(err, 'The test could not run.'));
    } finally {
      setTesting(false);
    }
  };

  const onRemove = async () => {
    try {
      take(await api.del<AiSettings>('/ai/settings/key'));
      notify('OpenAI key removed');
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setConfirmRemove(false);
    }
  };

  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!settings) return <LoadingScreen />;

  const modelOptions = Array.from(new Set([...(settings.models.length ? settings.models : SUGGESTED_MODELS), settings.model]));
  const busy = formState.isSubmitting || testing;

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, lg: 7 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
              <Stack spacing={2.5}>
                <Box>
                  <Typography variant="h6">OpenAI connection</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Used by “Write with AI” in the blog and “Edit with AI” in the page editor. Create a key at{' '}
                    <Link href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">
                      platform.openai.com/api-keys
                    </Link>
                    . The key is stored encrypted and never shown again.
                  </Typography>
                </Box>
                {error && <Alert severity="error" sx={{ wordBreak: 'break-word' }}>{error}</Alert>}
                <PasswordField
                  control={control}
                  name="apiKey"
                  label="API key"
                  autoComplete="new-password"
                  placeholder={settings.configured ? `${settings.keyHint} (saved)` : 'sk-…'}
                  helperText={
                    settings.configured ? (
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, color: 'success.dark' }}>
                        <CheckCircleOutlineIcon sx={{ fontSize: 16 }} aria-hidden />
                        Key {settings.keyHint} saved. Leave blank to keep it; enter a new one to replace it.
                      </Box>
                    ) : (
                      'No key saved yet.'
                    )
                  }
                />
                <Controller
                  control={control}
                  name="model"
                  render={({ field, fieldState }) => (
                    <Autocomplete
                      freeSolo
                      options={modelOptions}
                      value={field.value}
                      onChange={(_, v) => field.onChange(v ?? '')}
                      onInputChange={(_, v, reason) => reason === 'input' && field.onChange(v)}
                      onBlur={field.onBlur}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          inputRef={field.ref}
                          label="Model"
                          error={!!fieldState.error}
                          helperText={
                            fieldState.error?.message ??
                            (settings.models.length
                              ? `${settings.models.length} chat models available to this key. gpt-4o-mini is fast and inexpensive.`
                              : 'Test the connection to list the models this key can use. gpt-4o-mini is fast and inexpensive.')
                          }
                        />
                      )}
                    />
                  )}
                />
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="organization" label="Organization ID (optional)" placeholder="org-…" autoComplete="off" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="project" label="Project ID (optional)" placeholder="proj_…" autoComplete="off" />
                  </Grid>
                </Grid>
                <Controller
                  control={control}
                  name="temperature"
                  render={({ field }) => (
                    <Box>
                      <Typography id="ai-temperature-label" variant="body2" sx={{ fontWeight: 600 }}>
                        Creativity (temperature): {Number(field.value).toFixed(1)}
                      </Typography>
                      <Slider
                        aria-labelledby="ai-temperature-label"
                        value={Number(field.value)}
                        onChange={(_, v) => field.onChange(Array.isArray(v) ? v[0] : v)}
                        onBlur={field.onBlur}
                        min={0}
                        max={1.5}
                        step={0.1}
                        marks={[
                          { value: 0, label: 'Precise' },
                          { value: 0.7, label: 'Balanced' },
                          { value: 1.5, label: 'Creative' },
                        ]}
                        sx={{ mx: 1, width: 'calc(100% - 16px)' }}
                      />
                      <Typography variant="body2" color="text.secondary">
                        Reasoning models (o-series, GPT-5) ignore this setting.
                      </Typography>
                    </Box>
                  )}
                />
                <FormTextField
                  control={control}
                  name="baseUrl"
                  label="API base URL (optional)"
                  placeholder="https://api.openai.com/v1"
                  helperText="Leave blank for OpenAI. Only set this for an OpenAI-compatible gateway."
                  autoComplete="off"
                />
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={busy || !formState.isDirty}
                    startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
                  >
                    Save settings
                  </Button>
                  {settings.configured && (
                    <Button color="secondary" startIcon={<DeleteOutlineIcon />} disabled={busy} onClick={() => setConfirmRemove(true)}>
                      Remove key
                    </Button>
                  )}
                </Box>
              </Stack>
            </Box>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, lg: 5 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Box>
                <Typography variant="h6">Connection test</Typography>
                <Typography variant="body2" color="text.secondary">
                  Lists the models your key can use and sends a tiny request to the selected model. Uses the saved settings, so save changes first.
                </Typography>
              </Box>
              <Box aria-live="polite">
                <ConnectionStatus s={settings} />
              </Box>
              <Box>
                <Button
                  variant="outlined"
                  color="secondary"
                  onClick={onTest}
                  disabled={busy || !settings.configured || formState.isDirty}
                  startIcon={testing ? <CircularProgress size={16} color="inherit" /> : <PowerOutlinedIcon />}
                >
                  {testing ? 'Testing…' : 'Test connection'}
                </Button>
                {formState.isDirty && settings.configured && (
                  <Typography variant="body2" color="warning.main" sx={{ mt: 1 }}>
                    Save your changes before testing.
                  </Typography>
                )}
              </Box>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
      <ConfirmDialog
        open={confirmRemove}
        title="Remove the OpenAI key?"
        message="AI writing will be disabled for everyone until a new key is saved and tested."
        confirmLabel="Remove key"
        danger
        onClose={() => setConfirmRemove(false)}
        onConfirm={onRemove}
      />
    </Grid>
  );
}
