import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Link,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ConfirmDialog from '../ConfirmDialog';
import { useNotify } from '../Notify';
import { api, ApiError, errorMessage } from '../../api/client';
import type { SeoFields, SeoInspect, SeoLive, SeoOverride, SiteKey } from '../../types';
import { FORM_MODES } from '../../utils/forms';
import { emptySeo, SEO_KEYS, seoFromApi, seoShape, seoToInput } from './seoForm';
import SeoFieldsCard from './SeoFieldsCard';

export const SITE_HOSTS: Record<SiteKey, string> = { main: 'print-fast.com', shop: 'shop.print-fast.com' };

/** Same rules as the server: "/about-us" | "about-us/" -> "/about-us/"; "" -> "/". */
export function normalizeSeoPath(p: string) {
  const clean = String(p ?? '').split(/[?#]/)[0].trim().replace(/\/{2,}/g, '/');
  const trimmed = clean.replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed.toLowerCase()}/` : '/';
}

/** Accepts a full URL on one of the two sites, or a path. */
function splitUrl(raw: string): { site?: SiteKey; path: string } {
  const v = raw.trim();
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v);
      const host = u.hostname.replace(/^www\./, '');
      const site = (Object.keys(SITE_HOSTS) as SiteKey[]).find((k) => SITE_HOSTS[k] === host);
      return { site, path: u.pathname };
    } catch {
      return { path: v };
    }
  }
  return { path: v };
}

type Values = SeoFields & { site: SiteKey; path: string };

const schema = yup.object({
  site: yup.mixed<SiteKey>().oneOf(['main', 'shop'], 'Pick a website').defined(),
  path: yup
    .string()
    .defined()
    .trim()
    .required('Enter the page address, e.g. /about-us/')
    .max(500, 'This address is too long')
    .test('path', 'Use a path on the site, like /about-us/ or /blog/category/eddm/', (v) => {
      const { path } = splitUrl(v ?? '');
      return path.startsWith('/') && !path.startsWith('//') && !/\s/.test(path);
    }),
  ...seoShape,
}) as yup.ObjectSchema<Values>;

const FIELDS = ['site', 'path', ...SEO_KEYS];

export interface SeoOverrideTarget {
  site: SiteKey;
  path: string;
  /** Page title, for the dialog heading. */
  title?: string;
}

export interface SeoOverrideDialogProps {
  open: boolean;
  /** A known URL (edit/create its override). Omit to let the user enter one. */
  target?: SeoOverrideTarget | null;
  onClose: () => void;
  /** After save or reset; `item` is null after a reset. */
  onSaved?: (item: SeoOverride | null) => void;
}

/** SEO for one URL that the CMS doesn't own: built-in pages, blog listings, anything. */
export default function SeoOverrideDialog({ open, target, onClose, onSaved }: SeoOverrideDialogProps) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const notify = useNotify();
  const [existing, setExisting] = useState<SeoOverride | null>(null);
  const [live, setLive] = useState<SeoLive | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'reset' | 'discard' | null>(null);
  const inspected = useRef('');
  const pickMode = !target;

  const { control, handleSubmit, reset, getValues, setValue, setError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
    defaultValues: { site: 'main', path: '', ...emptySeo() },
  });
  const { isDirty, isSubmitting } = formState;
  const watchedSite = useWatch({ control, name: 'site' });
  const watchedPath = useWatch({ control, name: 'path' });

  /** Load the live values and any saved override for a URL. */
  const inspect = async (site: SiteKey, path: string, keepEdits: boolean) => {
    const key = `${site}:${path}`;
    inspected.current = key;
    setLoading(true);
    setLoadNote(null);
    try {
      const res = await api.get<SeoInspect>('/seo/inspect', { site, path });
      if (inspected.current !== key) return;
      setLive(res.live);
      setExisting(res.override);
      if (res.override) {
        reset({ site, path: res.override.path, ...seoFromApi(res.override) });
        if (keepEdits) setLoadNote('This address already has SEO settings; they are loaded below.');
      } else if (!keepEdits) {
        reset({ site, path, ...emptySeo() });
      }
      if (!res.live) setLoadNote((n) => n ?? 'Could not read the live page, so current values are not shown.');
    } catch (err) {
      if (inspected.current !== key) return;
      setLive(null);
      setExisting(null);
      if (!keepEdits) reset({ site, path, ...emptySeo() });
      setLoadNote(
        err instanceof ApiError && err.status === 404
          ? 'SEO overrides are not available on the server yet. You can look around, but saving will fail until it is updated.'
          : `Could not load the current SEO: ${errorMessage(err)}`,
      );
    } finally {
      if (inspected.current === key) setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setLoadNote(null);
    setExisting(null);
    setLive(null);
    if (target) {
      const path = normalizeSeoPath(target.path);
      reset({ site: target.site, path, ...emptySeo() });
      void inspect(target.site, path, false);
    } else {
      inspected.current = '';
      reset({ site: 'main', path: '', ...emptySeo() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.site, target?.path]);

  /** Add mode: look the URL up once the address is complete. */
  const lookup = () => {
    const raw = getValues('path');
    if (!raw?.trim()) return;
    const parts = splitUrl(raw);
    if (!parts.path.startsWith('/')) return;
    const site = parts.site ?? getValues('site');
    const path = normalizeSeoPath(parts.path);
    if (parts.site) setValue('site', parts.site, { shouldDirty: true });
    setValue('path', path, { shouldDirty: true, shouldValidate: true });
    if (inspected.current !== `${site}:${path}`) void inspect(site, path, true);
  };

  const requestClose = () => {
    if (isSubmitting) return;
    if (isDirty) setConfirm('discard');
    else onClose();
  };

  const onSubmit = async (values: Values) => {
    setFormError(null);
    const parts = splitUrl(values.path);
    const body = { site: parts.site ?? values.site, path: normalizeSeoPath(parts.path), ...seoToInput(values) };
    try {
      const { item } = existing
        ? await api.put<{ item: SeoOverride }>(`/seo/overrides/${existing.id}`, body)
        : await api.post<{ item: SeoOverride }>('/seo/overrides', body);
      notify(existing ? 'SEO updated' : 'SEO saved for this page');
      onSaved?.(item);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('path', { type: 'server', message: 'This address already has SEO settings. Edit that one instead.' });
        return;
      }
      let applied = false;
      if (err instanceof ApiError && err.details) {
        for (const [k, message] of Object.entries(err.details)) {
          if (FIELDS.includes(k)) {
            setError(k as keyof Values, { type: 'server', message }, { shouldFocus: !applied });
            applied = true;
          }
        }
      }
      if (!applied) setFormError(errorMessage(err, 'Could not save the SEO settings'));
    }
  };

  const doReset = async () => {
    if (!existing) return;
    try {
      await api.del(`/seo/overrides/${existing.id}`);
      notify('Restored the original SEO for this page');
      onSaved?.(null);
      setConfirm(null);
      onClose();
    } catch (err) {
      notify(errorMessage(err, 'Could not reset the SEO'), 'error');
      setConfirm(null);
    }
  };

  const site: SiteKey = target?.site ?? watchedSite ?? 'main';
  const path = target ? normalizeSeoPath(target.path) : normalizeSeoPath(splitUrl(watchedPath || '/').path);
  const host = SITE_HOSTS[site] ?? SITE_HOSTS.main;
  const liveUrl = `https://${host}${path}`;

  return (
    <>
      <Dialog open={open} onClose={requestClose} fullScreen={fullScreen} maxWidth="md" fullWidth aria-labelledby="seo-override-title" scroll="paper">
        <DialogTitle id="seo-override-title" sx={{ pr: 7 }}>
          {pickMode && !existing ? 'Add SEO for a URL' : `SEO: ${target?.title || path}`}
          {!pickMode && (
            <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
              <Link href={liveUrl} target="_blank" rel="noopener" color="secondary" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                {host}
                {path}
                <OpenInNewIcon sx={{ fontSize: 16 }} aria-hidden />
                <Box component="span" sx={{ border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' }}>
                  (opens in a new tab)
                </Box>
              </Link>
            </Typography>
          )}
          <IconButton aria-label="Close" onClick={requestClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Box
            component="form"
            id="seo-override-form"
            noValidate
            onSubmit={(e) => {
              e.stopPropagation();
              void handleSubmit(onSubmit)(e);
            }}
          >
            <Stack spacing={2.5}>
              <Alert severity="info">
                Fields you leave empty keep what the page publishes today{live ? ' (shown as “Currently”)' : ''}. Changes go live within about a minute; no redeploy needed.
              </Alert>
              {pickMode && (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <Controller
                    control={control}
                    name="site"
                    render={({ field, fieldState }) => (
                      <TextField
                        select
                        label="Website"
                        {...field}
                        onChange={(e) => {
                          field.onChange(e);
                          inspected.current = '';
                        }}
                        onBlur={() => {
                          field.onBlur();
                          lookup();
                        }}
                        error={!!fieldState.error}
                        helperText={fieldState.error?.message}
                        sx={{ minWidth: { sm: 220 } }}
                      >
                        <MenuItem value="main">print-fast.com</MenuItem>
                        <MenuItem value="shop">shop.print-fast.com</MenuItem>
                      </TextField>
                    )}
                  />
                  <Controller
                    control={control}
                    name="path"
                    render={({ field, fieldState }) => (
                      <TextField
                        fullWidth
                        required
                        label="Page address"
                        name={field.name}
                        inputRef={field.ref}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={() => {
                          field.onBlur();
                          lookup();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            lookup();
                          }
                        }}
                        placeholder="/about-us/"
                        error={!!fieldState.error}
                        helperText={fieldState.error?.message ?? 'A path like /about-us/ or /blog/category/eddm/, or paste the full link.'}
                        slotProps={{
                          input: { endAdornment: loading ? <CircularProgress size={18} aria-label="Checking the page" /> : undefined },
                        }}
                      />
                    )}
                  />
                </Stack>
              )}
              {loading && !pickMode ? (
                <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
                  <CircularProgress aria-label="Loading current SEO" />
                </Box>
              ) : (
                <>
                  {loadNote && <Alert severity="warning">{loadNote}</Alert>}
                  {formError && <Alert severity="error">{formError}</Alert>}
                  <SeoFieldsCard bare control={control} url={{ host, path }} live={live} fallback={{ title: target?.title }} imageFallbackLabel="the page's current image" />
                </>
              )}
            </Stack>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
          {existing && (
            <Button color="inherit" onClick={() => setConfirm('reset')} disabled={isSubmitting} sx={{ mr: 'auto' }}>
              Reset to original
            </Button>
          )}
          <Button onClick={requestClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="seo-override-form"
            variant="contained"
            disabled={isSubmitting || (loading && !pickMode)}
            startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Save SEO
          </Button>
        </DialogActions>
      </Dialog>
      <ConfirmDialog
        open={confirm === 'reset'}
        title="Reset to the original SEO?"
        message="This removes your SEO changes for this address. The page goes back to the title, description and tags built into the site."
        confirmLabel="Reset to original"
        onClose={() => setConfirm(null)}
        onConfirm={doReset}
      />
      <ConfirmDialog
        open={confirm === 'discard'}
        title="Discard unsaved changes?"
        message="Your SEO changes for this address have not been saved."
        confirmLabel="Discard"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          onClose();
        }}
      />
    </>
  );
}
