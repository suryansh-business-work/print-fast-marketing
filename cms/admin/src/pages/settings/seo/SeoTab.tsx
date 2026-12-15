import { useEffect, useState } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
  Link,
  MenuItem,
  Stack,
  Typography,
} from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import FormTextField from '../../../components/FormTextField';
import ImageField from '../../../components/ImageField';
import ChipListField from '../../../components/ChipListField';
import LoadingScreen from '../../../components/LoadingScreen';
import { useNotify } from '../../../components/Notify';
import { api, ApiError, errorMessage } from '../../../api/client';
import { ORG_TYPES, type SeoSettings } from '../../../types';
import { FORM_MODES } from '../../../utils/forms';
import { applyNestedServerErrors, deepTrim, isHttpsUrl, mergeDefaults, OPENING_HOURS, SEO_SETTINGS_DEFAULTS, seoSettingsSchema } from './seoSettingsForm';
import UrlOverridesSection from './UrlOverridesSection';
import { SettingsSection, SwitchRow } from './parts';

const mono = '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';
const srOnly = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;

const ORG_LABELS: Record<(typeof ORG_TYPES)[number], string> = {
  Organization: 'Organization',
  LocalBusiness: 'Local business',
  ProfessionalService: 'Professional service',
  Store: 'Store',
};

const SECTIONS = [
  { id: 'seo-general', label: 'General' },
  { id: 'seo-business', label: 'Business & local SEO' },
  { id: 'seo-verification', label: 'Verification' },
  { id: 'seo-robots', label: 'Robots & AI crawlers' },
  { id: 'seo-llms', label: 'llms.txt' },
  { id: 'seo-overrides', label: 'URL overrides' },
];

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} target="_blank" rel="noopener" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}>
      {children}
      <OpenInNewIcon sx={{ fontSize: 16 }} aria-hidden />
      <Box component="span" sx={srOnly}>
        (opens in a new tab)
      </Box>
    </Link>
  );
}

export default function SeoTab() {
  const notify = useNotify();
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<SeoSettings>({
    ...FORM_MODES,
    resolver: yupResolver(seoSettingsSchema) as unknown as Resolver<SeoSettings>,
    defaultValues: SEO_SETTINGS_DEFAULTS,
  });
  const { isDirty, isSubmitting } = formState;
  const enabled = useWatch({ control, name: 'enabled' });
  const template = useWatch({ control, name: 'titleTemplate' });
  const geoMetaOn = useWatch({ control, name: 'geoMeta.enabled' });
  const llmsOn = useWatch({ control, name: 'llms.enabled' });
  const orgType = useWatch({ control, name: 'organization.type' });

  useEffect(() => {
    api
      .get<{ seo: SeoSettings }>('/settings/seo')
      .then(({ seo }) => reset(mergeDefaults(SEO_SETTINGS_DEFAULTS, seo)))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setError(errorMessage(err));
      })
      .finally(() => setLoaded(true));
  }, [reset]);

  const onSubmit = async (values: SeoSettings) => {
    setError(null);
    try {
      const { seo } = await api.put<{ seo: SeoSettings }>('/settings/seo', deepTrim(values));
      reset(mergeDefaults(SEO_SETTINGS_DEFAULTS, seo));
      setMissing(false);
      notify('SEO & GEO settings saved. The site picks them up within about a minute.');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err, 'Could not save the SEO settings'));
    }
  };

  if (!loaded) return <LoadingScreen />;

  const example = (template || '%s').replace('%s', 'About us');
  const local = orgType !== 'Organization';

  return (
    <Stack spacing={3}>
      {missing && <Alert severity="warning">SEO settings are not available on the server yet. You can review the defaults below; saving will work once the server is updated.</Alert>}

      <Box component="nav" aria-label="SEO & GEO sections" sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {SECTIONS.map((s) => (
          <Chip key={s.id} component="a" href={`#${s.id}`} clickable label={s.label} variant="outlined" />
        ))}
      </Box>

      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)} aria-label="SEO & GEO settings">
        <Stack spacing={3}>
          <Card sx={{ borderColor: enabled ? 'success.main' : undefined }}>
            <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
              <SwitchRow
                control={control}
                name="enabled"
                title={enabled ? 'Dynamic SEO is on' : 'Dynamic SEO is off'}
                description={
                  enabled ? (
                    <>
                      The CMS sets the title, description, social tags, structured data and robots rules on every page of print-fast.com, the shop and the blog,
                      using these settings, URL overrides and each page's or post's own SEO fields.
                    </>
                  ) : (
                    <>
                      Pages show exactly what was built into the site. The settings and URL overrides on this page are kept but not used until you turn this
                      back on.
                    </>
                  )
                }
              />
            </CardContent>
          </Card>
          {error && <Alert severity="error">{error}</Alert>}

          <SettingsSection id="seo-general" title="General" description="Defaults used on every page that doesn't set its own.">
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, md: 6 }}>
                <FormTextField control={control} name="siteName" label="Site name" required counter={80} />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <FormTextField
                  control={control}
                  name="titleTemplate"
                  label="Title template"
                  counter={80}
                  placeholder="%s · PrintFast Marketing"
                  helperText={`%s is replaced by the page title. Example: ${example}`}
                />
              </Grid>
              <Grid size={12}>
                <FormTextField
                  control={control}
                  name="defaultDescription"
                  label="Default description"
                  multiline
                  minRows={2}
                  counter={200}
                  helperText="Used when a page has no description of its own."
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <ImageField control={control} name="defaultOgImage" label="Default social share image" aspectRatio="1.91 / 1" />
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                  Shown when a shared page has no image of its own. 1200×630 px.
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <Stack spacing={2.5}>
                  <FormTextField control={control} name="twitterHandle" label="X (Twitter) handle" placeholder="@printfast" />
                  <FormTextField control={control} name="locale" label="Locale" placeholder="en_US" helperText="Language and country, e.g. en_US." />
                </Stack>
              </Grid>
            </Grid>
          </SettingsSection>

          <SettingsSection
            id="seo-business"
            title="Business & local SEO"
            description="Published as Organization / LocalBusiness structured data, so Google, maps and AI assistants show the right name, contact details, hours and service areas."
          >
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, md: 6 }}>
                <FormTextField control={control} name="organization.type" label="Business type" select helperText="Local business or Store unlock address, hours and map details.">
                  {ORG_TYPES.map((t) => (
                    <MenuItem key={t} value={t}>
                      {ORG_LABELS[t]}
                    </MenuItem>
                  ))}
                </FormTextField>
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <FormTextField control={control} name="organization.name" label="Business name" counter={120} placeholder="PrintFast Marketing" />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <FormTextField control={control} name="organization.legalName" label="Legal name" counter={160} />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <FormTextField control={control} name="organization.url" label="Website" placeholder="https://print-fast.com" />
              </Grid>
              <Grid size={12}>
                <FormTextField control={control} name="organization.description" label="Business description" multiline minRows={2} counter={500} />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <ImageField control={control} name="organization.logo" label="Logo" aspectRatio="1 / 1" compact />
              </Grid>
              <Grid size={{ xs: 12, md: 8 }}>
                <Grid container spacing={2.5}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="organization.phone" label="Phone" type="tel" placeholder="+1 555 555 0100" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="organization.email" label="Email" type="email" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="organization.foundingDate" label="Founded" placeholder="2015 or 2015-04-01" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="organization.priceRange" label="Price range" placeholder="$$" helperText={local ? undefined : 'Used by local business types.'} />
                  </Grid>
                </Grid>
              </Grid>

              <Grid size={12}>
                <Typography variant="subtitle1" component="h3">
                  Address
                </Typography>
              </Grid>
              <Grid size={12}>
                <FormTextField control={control} name="organization.address.street" label="Street address" autoComplete="street-address" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <FormTextField control={control} name="organization.address.city" label="City" autoComplete="address-level2" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <FormTextField control={control} name="organization.address.region" label="State / region" placeholder="OH" autoComplete="address-level1" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <FormTextField control={control} name="organization.address.postalCode" label="ZIP / postal code" autoComplete="postal-code" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <FormTextField control={control} name="organization.address.country" label="Country" placeholder="US" autoComplete="country" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="organization.geo.lat" label="Latitude" type="number" numeric placeholder="39.9612" slotProps={{ htmlInput: { step: 'any', min: -90, max: 90 } }} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="organization.geo.lng" label="Longitude" type="number" numeric placeholder="-82.9988" slotProps={{ htmlInput: { step: 'any', min: -180, max: 180 } }} />
              </Grid>

              <Grid size={12}>
                <ChipListField
                  control={control}
                  name="organization.openingHours"
                  label="Opening hours"
                  placeholder="Mo-Fr 09:00-17:00"
                  max={14}
                  check={(v) => (OPENING_HOURS.test(v) ? undefined : 'use a format like Mo-Fr 09:00-17:00 or Sa 10:00-14:00')}
                  helperText="Press Enter after each. Days: Mo Tu We Th Fr Sa Su; times in 24-hour format."
                />
              </Grid>
              <Grid size={12}>
                <ChipListField
                  control={control}
                  name="organization.areaServed"
                  label="Service areas"
                  placeholder="Columbus, OH"
                  max={50}
                  helperText="Cities, counties, states or ZIP codes you serve. Press Enter or comma after each."
                />
              </Grid>
              <Grid size={12}>
                <ChipListField
                  control={control}
                  name="organization.sameAs"
                  label="Social profiles"
                  placeholder="https://www.facebook.com/printfast"
                  max={20}
                  check={(v) => (isHttpsUrl(v) ? undefined : 'use the full https:// link')}
                  helperText="Links to your Google Business Profile, Facebook, LinkedIn, Instagram, Yelp and so on. They tell search engines these profiles are you."
                />
              </Grid>

              <Grid size={12}>
                <Typography variant="subtitle1" component="h3">
                  Geo meta tags
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Optional region tags some local directories and regional search engines read. Google relies on the address above.
                </Typography>
              </Grid>
              <Grid size={12}>
                <SwitchRow control={control} name="geoMeta.enabled" title="Add geo meta tags" description="Adds geo.region, geo.placename and geo.position (from the coordinates above)." />
              </Grid>
              {geoMetaOn && (
                <>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="geoMeta.region" label="Region code" placeholder="US-OH" helperText="Country and state, ISO 3166 style." />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormTextField control={control} name="geoMeta.placename" label="Place name" placeholder="Columbus" counter={120} />
                  </Grid>
                </>
              )}
            </Grid>
          </SettingsSection>

          <SettingsSection
            id="seo-verification"
            title="Search engine verification"
            description={
              <>
                Proves to Google Search Console, Bing Webmaster Tools and others that you own the site. Paste only the code from the{' '}
                <Box component="code" sx={{ fontFamily: mono, fontSize: 13 }}>
                  content="…"
                </Box>{' '}
                part of the meta tag they give you.
              </>
            }
          >
            <Grid container spacing={2.5}>
              {(
                [
                  ['google', 'Google Search Console'],
                  ['bing', 'Bing Webmaster Tools'],
                  ['yandex', 'Yandex'],
                  ['pinterest', 'Pinterest'],
                  ['facebook', 'Facebook domain verification'],
                ] as const
              ).map(([key, label]) => (
                <Grid key={key} size={{ xs: 12, md: 6 }}>
                  <FormTextField control={control} name={`verification.${key}`} label={label} slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: mono, fontSize: 14 } } }} />
                </Grid>
              ))}
            </Grid>
          </SettingsSection>

          <SettingsSection
            id="seo-robots"
            title="Robots & AI crawlers"
            description={
              <>
                GEO (generative engine optimisation) means letting AI search, such as ChatGPT, Claude, Perplexity and Google's AI answers, read your pages so
                it can quote and link to you. These rules are published in <ExternalLink href="/robots.txt">robots.txt</ExternalLink>.
              </>
            }
          >
            <Stack spacing={2.5}>
              <SwitchRow
                control={control}
                name="robots.allowAiCrawlers"
                title="Allow AI crawlers"
                description="Lets GPTBot, ClaudeBot, PerplexityBot, Google-Extended and similar bots read the site. Turn off to ask them to stay away (well-behaved bots respect this)."
              />
              <ChipListField
                control={control}
                name="robots.disallow"
                label="Keep these paths out of search"
                placeholder="/thank-you/"
                max={50}
                check={(v) => (v.startsWith('/') ? undefined : 'paths start with /')}
                helperText="Each path becomes a Disallow rule for all crawlers."
              />
              <FormTextField
                control={control}
                name="robots.extra"
                label="Extra robots.txt lines"
                multiline
                minRows={3}
                maxRows={12}
                counter={5000}
                helperText="Added as written. For advanced rules only."
                slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: mono, fontSize: 13 } } }}
              />
            </Stack>
          </SettingsSection>

          <SettingsSection
            id="seo-llms"
            title="llms.txt"
            description={
              <>
                A plain-text guide for AI assistants: who you are, what you offer and which pages matter. Published at{' '}
                <ExternalLink href="/llms.txt">/llms.txt</ExternalLink>, with your main pages and recent posts listed automatically.
              </>
            }
          >
            <Stack spacing={2.5}>
              <SwitchRow control={control} name="llms.enabled" title="Publish llms.txt" />
              {llmsOn && (
                <>
                  <FormTextField
                    control={control}
                    name="llms.summary"
                    label="Summary"
                    multiline
                    minRows={3}
                    counter={1000}
                    helperText="Two or three sentences on what the business does and for whom."
                  />
                  <FormTextField
                    control={control}
                    name="llms.extra"
                    label="Extra content (Markdown)"
                    multiline
                    minRows={6}
                    maxRows={20}
                    counter={20000}
                    helperText="Optional. Services, areas, FAQs or links you want AI tools to know about."
                    slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: mono, fontSize: 13 } } }}
                  />
                </>
              )}
            </Stack>
          </SettingsSection>

          <Box
            sx={{
              position: 'sticky',
              bottom: 0,
              zIndex: 2,
              mx: { xs: -2, sm: 0 },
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
              Save SEO settings
            </Button>
          </Box>
        </Stack>
      </Box>

      <UrlOverridesSection />
    </Stack>
  );
}
