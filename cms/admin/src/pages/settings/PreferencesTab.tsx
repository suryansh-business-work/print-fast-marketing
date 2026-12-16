import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  Grid,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FormTextField from '../../components/FormTextField';
import ChipListField from '../../components/ChipListField';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { FORM_MODES } from '../../utils/forms';
import { loadDisplayPreferences } from '../../utils/format';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors } from './seo/seoSettingsForm';

// Server: cms/server/src/lib/preferences.ts, routes/preferences.ts. Every option is wired to behaviour.
const MEDIA_KINDS = ['image', 'audio', 'video', 'document'] as const;
const KIND_LABEL: Record<(typeof MEDIA_KINDS)[number], string> = { image: 'Images', audio: 'Audio', video: 'Video', document: 'PDF documents' };
const DATE_FORMATS = ['medium', 'short', 'long', 'iso'] as const;
const LANGUAGES = ['en-US', 'en-GB', 'en-CA', 'en-AU', 'en-IN', 'es-US', 'es-ES', 'fr-FR', 'fr-CA', 'de-DE', 'hi-IN'];

const int = (min: number, max: number, msg?: string) => yup.number().typeError('Enter a number').integer('Whole numbers only').min(min, msg ?? `At least ${min}`).max(max, `At most ${max}`).required('Required');

const isIpRule = (v: string) => {
  const [ip, bits] = v.trim().split('/');
  const v4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);
  const v6 = !v4 && /^[0-9a-f:]+$/i.test(ip) && ip.includes(':');
  if (!v4 && !v6) return false;
  if (bits === undefined) return true;
  const n = Number(bits);
  return Number.isInteger(n) && n >= 0 && n <= (v4 ? 32 : 128);
};

const schema = yup.object({
  locale: yup.object({
    language: yup.string().trim().required('Pick a language'),
    timeZone: yup.string().trim().required('Pick a time zone'),
    dateFormat: yup.string().oneOf([...DATE_FORMATS]).required() as yup.Schema<(typeof DATE_FORMATS)[number]>,
  }),
  blog: yup.object({ postsPerPage: int(3, 48), relatedPosts: int(0, 3), showReadingTime: yup.boolean().defined() }),
  feed: yup.object({ enabled: yup.boolean().defined(), items: int(5, 100) }),
  media: yup.object({
    maxUploadMb: int(0, 500),
    allowedKinds: yup.array(yup.string().oneOf([...MEDIA_KINDS]).required()).min(1, 'Allow at least one kind of file').defined(),
  }),
  maintenance: yup.object({
    enabled: yup.boolean().defined(),
    title: yup.string().trim().max(120).defined(),
    message: yup.string().trim().max(1000).defined(),
    retryAfterMinutes: int(1, 1440),
    allowPaths: yup.array(yup.string().required()).max(50).defined(),
  }),
  security: yup.object({
    sessionDays: int(1, 90, 'At least 1 day'),
    strongPasswords: yup.boolean().defined(),
    loginAttempts: int(3, 100),
    adminIps: yup.array(yup.string().required()).max(50).defined(),
  }),
});
type Values = yup.InferType<typeof schema>;

const timeZones = (): string[] => {
  try {
    return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
  } catch {
    return ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata'];
  }
};

function sampleDate(language: string, timeZone: string, style: string) {
  const d = new Date();
  try {
    if (style === 'iso') return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(d);
    const opts: Record<string, Intl.DateTimeFormatOptions> = {
      medium: { year: 'numeric', month: 'short', day: 'numeric' },
      short: { year: 'numeric', month: '2-digit', day: '2-digit' },
      long: { year: 'numeric', month: 'long', day: 'numeric' },
    };
    return new Intl.DateTimeFormat(language, { ...opts[style], hour: '2-digit', minute: '2-digit', timeZone }).format(d);
  } catch {
    return '—';
  }
}

export default function PreferencesTab() {
  const notify = useNotify();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [yourIp, setYourIp] = useState('');
  const [exporting, setExporting] = useState(false);
  const zones = useMemo(timeZones, []);

  const { control, handleSubmit, reset, setValue, getValues, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
  });

  useEffect(() => {
    api
      .get<{ preferences: Values; yourIp: string }>('/preferences')
      .then((r) => {
        reset(r.preferences);
        setYourIp(r.yourIp);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoaded(true));
  }, [reset]);

  const locale = useWatch({ control, name: 'locale' });
  const maintenance = useWatch({ control, name: 'maintenance.enabled' });
  const feedOn = useWatch({ control, name: 'feed.enabled' });

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      const r = await api.put<{ preferences: Values; yourIp: string }>('/preferences', v);
      reset(r.preferences);
      setYourIp(r.yourIp);
      void loadDisplayPreferences();
      notify('Site preferences saved');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  };

  const exportAll = async () => {
    setExporting(true);
    try {
      await api.download('/preferences/export', undefined, 'printfast-cms-export.json');
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setExporting(false);
    }
  };

  if (!loaded) return <LoadingScreen />;
  if (error && !formState.defaultValues?.locale) return <Alert severity="error">{error}</Alert>;

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}

        <SettingsSection id="pref-locale" title="Language & time" description="How dates and times read across the admin portal.">
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <Controller
                control={control}
                name="locale.language"
                render={({ field, fieldState }) => (
                  <Autocomplete
                    freeSolo
                    options={LANGUAGES}
                    value={field.value ?? ''}
                    onChange={(_, v) => field.onChange(v ?? '')}
                    onInputChange={(_, v) => field.onChange(v)}
                    renderInput={(p) => <TextField {...p} label="Language" error={!!fieldState.error} helperText={fieldState.error?.message ?? 'A tag like en-US'} />}
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <Controller
                control={control}
                name="locale.timeZone"
                render={({ field, fieldState }) => (
                  <Autocomplete
                    options={zones}
                    value={field.value ?? null}
                    onChange={(_, v) => field.onChange(v ?? '')}
                    renderInput={(p) => <TextField {...p} label="Time zone" error={!!fieldState.error} helperText={fieldState.error?.message ?? 'Dates show in this zone'} />}
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="locale.dateFormat" label="Date format" select helperText={locale ? `e.g. ${sampleDate(locale.language, locale.timeZone, locale.dateFormat)}` : undefined}>
                <MenuItem value="medium">Medium (Dec 16, 2026)</MenuItem>
                <MenuItem value="short">Short (12/16/2026)</MenuItem>
                <MenuItem value="long">Long (December 16, 2026)</MenuItem>
                <MenuItem value="iso">ISO (2026-12-16)</MenuItem>
              </FormTextField>
            </Grid>
          </Grid>
        </SettingsSection>

        <SettingsSection id="pref-blog" title="Blog reading" description="How the blog at print-fast.com/blog lists and shows posts.">
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="blog.postsPerPage" label="Posts per page" type="number" numeric helperText="Blog home, categories, tags, search (3–48)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="blog.relatedPosts" label="Related posts under a post" type="number" numeric helperText="0 hides the section (up to 3)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <SwitchRow control={control} name="blog.showReadingTime" title="Show reading time" description="“5 min read” on cards and posts." />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <SwitchRow control={control} name="feed.enabled" title="RSS feed" description="print-fast.com/blog/rss.xml" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="feed.items" label="Posts in the feed" type="number" numeric disabled={!feedOn} helperText="Newest first (5–100)" />
            </Grid>
          </Grid>
        </SettingsSection>

        <SettingsSection id="pref-media" title="Media uploads" description="Limits for files uploaded to the media library and editors.">
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="media.maxUploadMb" label="Largest file (MB)" type="number" numeric helperText="0 = built-in limits (images 10 MB, PDF 50 MB, audio 100 MB, video 500 MB)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 8 }}>
              <Controller
                control={control}
                name="media.allowedKinds"
                render={({ field, fieldState }) => {
                  const value: string[] = field.value ?? [];
                  return (
                    <Box>
                      <Typography sx={{ fontWeight: 600 }}>Allowed kinds of file</Typography>
                      <FormGroup row>
                        {MEDIA_KINDS.map((k) => (
                          <FormControlLabel
                            key={k}
                            control={<Checkbox checked={value.includes(k)} onChange={(e) => field.onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />}
                            label={KIND_LABEL[k]}
                          />
                        ))}
                      </FormGroup>
                      <FormHelperText error={!!fieldState.error}>{fieldState.error?.message ?? 'Files are always checked by their content, not their name.'}</FormHelperText>
                    </Box>
                  );
                }}
              />
            </Grid>
          </Grid>
        </SettingsSection>

        <SettingsSection id="pref-maintenance" title="Maintenance mode" description="Show visitors a “back soon” page (HTTP 503, which tells search engines to come back later) on every page of print-fast.com, the shop and the blog.">
          <Stack spacing={2}>
            <SwitchRow control={control} name="maintenance.enabled" title="Maintenance mode is on" description="Signed-in admins still see the site, so you can check your work." />
            {maintenance && <Alert severity="warning">Visitors currently see the maintenance page instead of the website once you save.</Alert>}
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 8 }}>
                <FormTextField control={control} name="maintenance.title" label="Heading" counter={120} />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <FormTextField control={control} name="maintenance.retryAfterMinutes" label="Expected minutes" type="number" numeric helperText="Sent as Retry-After to search engines" />
              </Grid>
            </Grid>
            <FormTextField control={control} name="maintenance.message" label="Message" multiline minRows={3} counter={1000} />
            <ChipListField
              control={control}
              name="maintenance.allowPaths"
              label="Stay open"
              placeholder="/contact-us/ or /lp/*"
              helperText="Pages that stay available during maintenance. End with * for everything under a path."
              max={50}
              check={(v) => (v.startsWith('/') ? undefined : 'Use a path that starts with /')}
            />
          </Stack>
        </SettingsSection>

        <SettingsSection id="pref-security" title="Admin security" description="Sign-in rules for this admin portal.">
          <Stack spacing={2}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <FormTextField control={control} name="security.sessionDays" label="Stay signed in for (days)" type="number" numeric helperText="Applies from the next sign-in (1–90)" />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <FormTextField control={control} name="security.loginAttempts" label="Sign-in attempts per 15 min" type="number" numeric helperText="Per IP address, then a 15-minute wait" />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <SwitchRow control={control} name="security.strongPasswords" title="Require strong passwords" description="12+ characters with upper- and lower-case, a number and a symbol, for every new password." />
              </Grid>
            </Grid>
            <ChipListField
              control={control}
              name="security.adminIps"
              label="Allowed admin IP addresses"
              placeholder="203.0.113.7 or 203.0.113.0/24"
              helperText={
                <>
                  Empty = any address. When set, signing in and using the admin portal only work from these addresses. AI apps connected over MCP are not affected. Your address now: <strong>{yourIp || 'unknown'}</strong>
                </>
              }
              max={50}
              check={(v) => (isIpRule(v) ? undefined : 'Use an IP like 203.0.113.7 or a range like 203.0.113.0/24')}
            />
            {yourIp && (
              <Box>
                <Button
                  size="small"
                  onClick={() => {
                    const list = getValues('security.adminIps') ?? [];
                    if (!list.includes(yourIp)) setValue('security.adminIps', [...list, yourIp], { shouldDirty: true, shouldValidate: true });
                  }}
                >
                  Add my address ({yourIp})
                </Button>
              </Box>
            )}
          </Stack>
        </SettingsSection>

        <SettingsSection id="pref-danger" title="Danger zone" description="A full copy of the CMS content: pages, blog posts, categories and tags, authors, SEO settings, menus, redirects and media records (not the files). Passwords and API keys are left out.">
          <Button variant="outlined" color="error" startIcon={exporting ? <CircularProgress size={14} /> : <FileDownloadOutlinedIcon />} onClick={() => void exportAll()} disabled={exporting}>
            Export all content (JSON)
          </Button>
        </SettingsSection>

        <Box sx={{ position: 'sticky', bottom: 16, zIndex: 2, display: 'flex', justifyContent: 'flex-end' }}>
          <Button type="submit" variant="contained" size="large" disabled={formState.isSubmitting || !formState.isDirty} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined} sx={{ boxShadow: 4 }}>
            Save preferences
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}
