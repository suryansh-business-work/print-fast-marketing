import { useSite } from '../../features/SiteContext';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid,
  Link,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import FormTextField from '../../components/FormTextField';
import ChipListField from '../../components/ChipListField';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { FORM_MODES } from '../../utils/forms';
import { useDebounced } from '../../utils/useDebounced';
import { useFeatures } from '../../features/FeaturesContext';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors } from './seo/seoSettingsForm';

// Server: cms/server/src/lib/siteFiles.ts, routes/siteFiles.ts.
type Site = 'main' | 'shop';
const SITE_LABEL: Record<Site, string> = { main: 'print-fast.com', shop: 'shop.print-fast.com' };
const CHANGEFREQS = ['', 'always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'] as const;
const mono = '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';

const robotsShape = yup.object({
  mode: yup.string().oneOf(['generated', 'custom']).required() as yup.Schema<'generated' | 'custom'>,
  custom: yup
    .string()
    .max(50_000, 'Keep robots.txt under 50,000 characters')
    .defined()
    .test('ua', 'A robots.txt needs at least one "User-agent:" line', function (v) {
      return this.parent.mode !== 'custom' || /^\s*user-agent\s*:/im.test(v ?? '');
    }),
});

const sitemapShape = yup.object({
  enabled: yup.boolean().defined(),
  path: yup
    .string()
    .trim()
    .required('Enter a path')
    .matches(/^\/[a-z0-9][a-z0-9._/-]*\.xml$/i, 'Use a path ending in .xml, like /sitemap.xml')
    .test('reserved', 'This address is used by the CMS or the blog', (v) => !v || (!/^\/(admin|api|media|blog)(\/|$)/i.test(v) && v !== '/pages-sitemap.xml')),
  index: yup.boolean().defined(),
  include: yup.object({
    builtIn: yup.boolean().defined(),
    cmsPages: yup.boolean().defined(),
    posts: yup.boolean().defined(),
    taxonomies: yup.boolean().defined(),
    authors: yup.boolean().defined(),
  }),
  exclude: yup.array(yup.string().trim().required().max(300)).max(200).defined(),
  changefreq: yup.string().oneOf([...CHANGEFREQS]).defined(),
  priority: yup
    .number()
    .nullable()
    .defined()
    .transform((v, orig) => (orig === '' || orig === null || Number.isNaN(v) ? null : v))
    .min(0, 'Between 0.0 and 1.0')
    .max(1, 'Between 0.0 and 1.0'),
});

const schema = yup.object({
  robots: yup.object({ main: robotsShape, shop: robotsShape }),
  sitemap: yup.object({ main: sitemapShape, shop: sitemapShape }),
});
type Values = yup.InferType<typeof schema>;

interface Urls {
  robots: string;
  sitemap: string;
  pagesSitemap: string;
  staticSitemap: string;
  blogSitemap?: string;
}
interface Loaded {
  files: Values;
  urls: Record<Site, Urls>;
  seoEnabled: boolean;
}

const checkPath = (v: string) => (/^\/[^\s]*$/.test(v) ? undefined : 'Use a path that starts with /, like /thank-you/ or /lp/*');

function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} target="_blank" rel="noreferrer" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontFamily: mono, fontSize: 13, wordBreak: 'break-all' }}>
      {children}
      <OpenInNewIcon sx={{ fontSize: 14 }} aria-label="(opens in a new tab)" />
    </Link>
  );
}

export default function SiteFilesTab() {
  const notify = useNotify();
  const { on } = useFeatures();
  const robotsOn = on('seo.robots');
  const sitemapOn = on('seo.sitemap');
  const { site, setSite } = useSite();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [robotsPreview, setRobotsPreview] = useState<{ text: string | null; source: string } | null>(null);
  const [sitemapPreview, setSitemapPreview] = useState<{ xml: string; count: number; kind: string; url: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const { control, handleSubmit, reset, setValue, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
  });

  useEffect(() => {
    api
      .get<Loaded>('/site-files')
      .then((r) => {
        setLoaded(r);
        reset(r.files);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [reset]);

  const values = useWatch({ control }) as Values | undefined;
  const debounced = useDebounced(values?.robots, 500);

  // Live preview of the served robots.txt (unsaved settings).
  useEffect(() => {
    if (!loaded || !robotsOn || !values) return;
    let cancelled = false;
    api
      .post<{ text: string | null; source: string }>('/site-files/robots/preview', { site, files: { ...values, robots: debounced } })
      .then((r) => !cancelled && setRobotsPreview(r))
      .catch(() => !cancelled && setRobotsPreview(null));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, site, loaded, robotsOn]);

  useEffect(() => setSitemapPreview(null), [site]);

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      const r = await api.put<Loaded>('/site-files', v);
      setLoaded(r);
      reset(r.files);
      notify('Saved. robots.txt and the sitemap update within 5 minutes (cache).');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  };

  const startFromGenerated = async () => {
    try {
      const r = await api.get<{ text: string }>('/site-files/robots/generated', { site });
      setValue(`robots.${site}.custom`, r.text, { shouldDirty: true, shouldValidate: true });
      setValue(`robots.${site}.mode`, 'custom', { shouldDirty: true });
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const previewSitemap = async () => {
    if (!values) return;
    setPreviewing(true);
    try {
      setSitemapPreview(await api.post('/site-files/sitemap/preview', { site, files: values }));
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setPreviewing(false);
    }
  };

  if (error && !loaded) return <Alert severity="error">{error}</Alert>;
  if (!loaded || !values?.robots) return <LoadingScreen />;

  const urls = loaded.urls[site];
  const robots = values.robots[site];
  const sm = values.sitemap[site];

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Stack spacing={3}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
          <ToggleButtonGroup exclusive size="small" color="primary" value={site} onChange={(_, v) => v && setSite(v)} aria-label="Website">
            <ToggleButton value="main">Main site · print-fast.com</ToggleButton>
            <ToggleButton value="shop">Shop · shop.print-fast.com</ToggleButton>
          </ToggleButtonGroup>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting || !formState.isDirty} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Save
          </Button>
        </Stack>
        {error && <Alert severity="error">{error}</Alert>}

        {robotsOn && (
          <SettingsSection
            id="robots"
            title="robots.txt"
            description="Tells search engines and AI crawlers what they may read. The generated file follows the rules in Settings → SEO & GEO."
          >
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, lg: 6 }}>
                <Stack spacing={2}>
                  <Controller
                    control={control}
                    name={`robots.${site}.mode`}
                    render={({ field }) => (
                      <RadioGroup value={field.value ?? 'generated'} onChange={(e) => field.onChange(e.target.value)} aria-label="robots.txt source">
                        <FormControlLabel value="generated" control={<Radio />} label={<Box><Typography sx={{ fontWeight: 600 }}>Generated</Typography><Typography variant="body2" color="text.secondary">From the SEO & GEO rules, with every sitemap listed.</Typography></Box>} sx={{ alignItems: 'flex-start', mb: 1 }} />
                        <FormControlLabel value="custom" control={<Radio />} label={<Box><Typography sx={{ fontWeight: 600 }}>Custom</Typography><Typography variant="body2" color="text.secondary">Exactly the text below.</Typography></Box>} sx={{ alignItems: 'flex-start' }} />
                      </RadioGroup>
                    )}
                  />
                  {robots.mode === 'generated' && !loaded.seoEnabled && (
                    <Alert severity="warning">SEO & GEO is switched off, so the website&apos;s own robots.txt is served. Switch SEO & GEO on, or use a custom file.</Alert>
                  )}
                  {robots.mode === 'custom' && (
                    <>
                      <FormTextField
                        control={control}
                        name={`robots.${site}.custom`}
                        label={`robots.txt for ${SITE_LABEL[site]}`}
                        multiline
                        minRows={14}
                        maxRows={30}
                        slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: mono, fontSize: 13 } } }}
                      />
                      <Box>
                        <Button size="small" startIcon={<RestartAltIcon />} onClick={() => void startFromGenerated()}>
                          Start from the generated file
                        </Button>
                      </Box>
                    </>
                  )}
                </Stack>
              </Grid>
              <Grid size={{ xs: 12, lg: 6 }}>
                <Typography variant="overline" color="text.secondary">
                  Served at <OpenLink href={urls.robots}>{urls.robots}</OpenLink>
                </Typography>
                <Box
                  component="pre"
                  aria-live="polite"
                  aria-label="robots.txt preview"
                  sx={{ m: 0, mt: 1, p: 2, borderRadius: 2, bgcolor: 'grey.900', color: 'grey.100', fontFamily: mono, fontSize: 12.5, lineHeight: 1.6, maxHeight: 420, overflow: 'auto', whiteSpace: 'pre-wrap' }}
                >
                  {robotsPreview?.text ?? (robotsPreview ? '# The website’s own robots.txt is served (nothing from the CMS).' : 'Loading…')}
                </Box>
                <Typography variant="caption" color="text.secondary">
                  Live preview of the unsaved settings.
                </Typography>
              </Grid>
            </Grid>
          </SettingsSection>
        )}

        {sitemapOn && (
          <SettingsSection
            id="sitemap"
            title="Sitemap"
            description={
              <>
                A sitemap served by the CMS at the address you choose. Off: the website&apos;s own sitemap ({' '}
                <OpenLink href={urls.staticSitemap}>/sitemap-index.xml</OpenLink>) is used. Pages built in the CMS are always listed at <OpenLink href={urls.pagesSitemap}>/pages-sitemap.xml</OpenLink>.
              </>
            }
          >
            <Stack spacing={2.5}>
              <SwitchRow control={control} name={`sitemap.${site}.enabled`} title="Serve a CMS sitemap" description="Replaces any file the website has at the same address." />
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <FormTextField control={control} name={`sitemap.${site}.path`} label="Address" placeholder="/sitemap.xml" helperText="Ends in .xml. /sitemap.xml is where search engines look first." />
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <FormTextField control={control} name={`sitemap.${site}.changefreq`} label="Change frequency" select helperText="Optional hint">
                    {CHANGEFREQS.map((c) => (
                      <MenuItem key={c || 'none'} value={c}>
                        {c || 'Not set'}
                      </MenuItem>
                    ))}
                  </FormTextField>
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <FormTextField control={control} name={`sitemap.${site}.priority`} label="Priority" type="number" numeric slotProps={{ htmlInput: { step: 0.1, min: 0, max: 1 } }} helperText="0.0–1.0; home is 1.0" />
                </Grid>
              </Grid>
              <SwitchRow
                control={control}
                name={`sitemap.${site}.index`}
                title="Sitemap index"
                description="List the other sitemaps (the website's own, /pages-sitemap.xml and the blog's) instead of every address. Exclusions and frequency/priority then don't apply."
              />
              <Box>
                <Typography sx={{ fontWeight: 600, mb: 1 }}>Include</Typography>
                <Grid container spacing={1}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <SwitchRow control={control} name={`sitemap.${site}.include.builtIn`} title="Built-in website pages" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <SwitchRow control={control} name={`sitemap.${site}.include.cmsPages`} title="Pages built in the CMS" />
                  </Grid>
                  {site === 'main' && (
                    <>
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <SwitchRow control={control} name="sitemap.main.include.posts" title="Blog posts" />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <SwitchRow control={control} name="sitemap.main.include.taxonomies" title="Blog categories & tags" />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <SwitchRow control={control} name="sitemap.main.include.authors" title="Blog author pages" />
                      </Grid>
                    </>
                  )}
                </Grid>
              </Box>
              <ChipListField
                control={control}
                name={`sitemap.${site}.exclude`}
                label="Leave out"
                placeholder="/thank-you/ or /lp/*"
                helperText="Exact paths, or a prefix ending in *. Pages set to noindex are always left out."
                max={200}
                check={checkPath}
                disabled={sm?.index}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
                <Button variant="outlined" color="secondary" startIcon={previewing ? <CircularProgress size={14} /> : <VisibilityOutlinedIcon />} onClick={() => void previewSitemap()} disabled={previewing}>
                  Preview sitemap
                </Button>
                {sm?.enabled && loaded.files.sitemap[site].enabled && <OpenLink href={urls.sitemap}>{urls.sitemap}</OpenLink>}
              </Stack>
              {sitemapPreview && (
                <Box>
                  <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
                    <Chip size="small" label={sitemapPreview.kind === 'index' ? `${sitemapPreview.count} sitemaps` : `${sitemapPreview.count} addresses`} color="primary" />
                    <Chip size="small" variant="outlined" label={sitemapPreview.url} />
                  </Stack>
                  <Box component="pre" sx={{ m: 0, p: 2, borderRadius: 2, bgcolor: 'grey.900', color: 'grey.100', fontFamily: mono, fontSize: 12, maxHeight: 360, overflow: 'auto' }}>
                    {sitemapPreview.xml}
                  </Box>
                </Box>
              )}
              <Alert severity="info">
                After changing the sitemap address, submit it in{' '}
                <Link href="https://search.google.com/search-console/sitemaps" target="_blank" rel="noreferrer">
                  Google Search Console → Sitemaps
                </Link>{' '}
                and{' '}
                <Link href="https://www.bing.com/webmasters/sitemaps" target="_blank" rel="noreferrer">
                  Bing Webmaster Tools
                </Link>
                . The generated robots.txt lists it automatically; a custom one needs a <code>Sitemap:</code> line.
              </Alert>
            </Stack>
          </SettingsSection>
        )}

        {!robotsOn && !sitemapOn && <Alert severity="info">The robots.txt editor and sitemap settings are switched off in Settings → Advanced.</Alert>}
      </Stack>
    </Box>
  );
}
