import { useId, useState } from 'react';
import { Controller, useFormState, useWatch, type Control, type FieldValues } from 'react-hook-form';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
  type TextFieldProps,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import ImageField from '../ImageField';
import type { SeoFields, SeoLive } from '../../types';
import { brand } from '../../theme';
import { jsonProblem, SEO_LIMITS, SEO_SOFT, truncateLikeGoogle } from './seoForm';

type SeoKey = keyof SeoFields;

export interface SeoFieldsCardProps<T extends FieldValues> {
  /** A form whose values contain every SeoFields key at the top level. */
  control: Control<T>;
  /** Card heading. */
  heading?: string;
  /** Render without the Card wrapper (inside a dialog). */
  bare?: boolean;
  /** Where the page lives, for the previews and the canonical placeholder. */
  url: { host: string; path: string };
  /** Used when a field is empty: page/post title, excerpt, cover image. */
  fallback?: { title?: string; description?: string; image?: string | null };
  /** What the live page publishes today: shown as "Currently: …" hints. */
  live?: SeoLive | null;
  /** Explains the image fallback, e.g. "the cover image". */
  imageFallbackLabel?: string;
  disabled?: boolean;
}

const mono = '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';

const currently = (value: string | undefined) => (value ? `Currently: ${truncateLikeGoogle(value, 110)}` : '');

function SoftHint({ length, min, max }: { length: number; min: number; max: number }) {
  if (!length) return null;
  if (length < min) return <>A bit short: aim for {min}–{max} characters.</>;
  if (length > max) return <>Google may cut this off: aim for {min}–{max} characters.</>;
  return null;
}

/** Controller + TextField with an "n / max" counter and a soft length hint. */
function SeoTextField({
  control,
  name,
  max,
  soft,
  helperText,
  ...rest
}: Omit<TextFieldProps, 'name'> & { control: Control<SeoFields>; name: SeoKey; max: number; soft?: { min: number; max: number } }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value = typeof field.value === 'string' ? field.value : '';
        const len = value.trim().length;
        const soft2 = !!soft && !fieldState.error && len > 0 && (len < soft.min || len > soft.max);
        const message = fieldState.error?.message ?? (soft2 ? <SoftHint length={len} min={soft!.min} max={soft!.max} /> : helperText);
        return (
          <TextField
            fullWidth
            {...rest}
            name={field.name}
            inputRef={field.ref}
            value={value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={!!fieldState.error}
            helperText={
              <Box component="span" sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Box component="span" sx={{ color: soft2 ? 'warning.main' : undefined }}>
                  {message}
                </Box>
                <Box component="span" sx={{ flexShrink: 0, color: value.length > max ? 'error.main' : soft2 ? 'warning.main' : undefined }}>
                  {value.length} / {max}
                </Box>
              </Box>
            }
          />
        );
      }}
    />
  );
}

function SwitchField({ control, name, title, description }: { control: Control<SeoFields>; name: 'noindex' | 'nofollow'; title: string; description: string }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <FormControlLabel
          sx={{ alignItems: 'flex-start', ml: 0, gap: 1 }}
          control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} onBlur={field.onBlur} slotProps={{ input: { ref: field.ref } }} sx={{ mt: -0.5 }} />}
          label={
            <Box>
              <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
              <Typography variant="body2" color="text.secondary">
                {description}
              </Typography>
            </Box>
          }
        />
      )}
    />
  );
}

function PreviewLabel({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="caption" component="p" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', mb: 1 }}>
      {children}
    </Typography>
  );
}

function GooglePreview({ host, path, title, description }: { host: string; path: string; title: string; description: string }) {
  const crumbs = path.split('/').filter(Boolean);
  return (
    <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: '#fff', border: `1px solid ${brand.ink100}`, fontFamily: 'Arial, Helvetica, sans-serif' }}>
      <PreviewLabel>Google preview</PreviewLabel>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
        <Box aria-hidden sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: '50%', bgcolor: brand.ink100, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700, color: brand.navy }}>
          PF
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: 14, color: '#202124', lineHeight: 1.3 }} noWrap>
            {host}
          </Typography>
          <Typography sx={{ fontSize: 12, color: '#4d5156', lineHeight: 1.3 }} noWrap>
            https://{host}
            {crumbs.length ? ` › ${crumbs.join(' › ')}` : ''}
          </Typography>
        </Box>
      </Box>
      <Typography sx={{ fontSize: 20, color: '#1a0dab', lineHeight: 1.3, mt: 0.75, overflowWrap: 'anywhere' }}>{truncateLikeGoogle(title, SEO_SOFT.title.max)}</Typography>
      <Typography sx={{ fontSize: 14, color: '#4d5156', lineHeight: 1.58, mt: 0.25, overflowWrap: 'anywhere' }}>
        {description ? truncateLikeGoogle(description, SEO_SOFT.description.max) : <em>No description yet: Google will pick text from the page.</em>}
      </Typography>
    </Box>
  );
}

function SocialPreview({ host, title, description, image }: { host: string; title: string; description: string; image: string }) {
  return (
    <Box>
      <PreviewLabel>Social card preview</PreviewLabel>
      <Box sx={{ borderRadius: 2.5, overflow: 'hidden', border: `1px solid ${brand.ink200}`, bgcolor: '#fff' }}>
        {image ? (
          <Box component="img" src={image} alt="" sx={{ display: 'block', width: '100%', aspectRatio: '1.91 / 1', objectFit: 'cover', bgcolor: brand.ink50 }} />
        ) : (
          <Box sx={{ aspectRatio: '1.91 / 1', display: 'grid', placeItems: 'center', bgcolor: brand.ink50, color: 'text.secondary', textAlign: 'center', p: 2 }}>
            <Box>
              <ImageOutlinedIcon aria-hidden />
              <Typography variant="body2">No image: links will share without a picture.</Typography>
            </Box>
          </Box>
        )}
        <Box sx={{ px: 1.75, py: 1.25, bgcolor: '#f0f2f5', borderTop: `1px solid ${brand.ink100}` }}>
          <Typography sx={{ fontSize: 12, color: '#4d5156', textTransform: 'uppercase', letterSpacing: '0.02em' }} noWrap>
            {host}
          </Typography>
          <Typography sx={{ fontSize: 16, fontWeight: 700, color: '#1c1e21', lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {title}
          </Typography>
          {description && (
            <Typography sx={{ fontSize: 14, color: '#4d5156', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {description}
            </Typography>
          )}
        </Box>
      </Box>
    </Box>
  );
}

const ADVANCED: SeoKey[] = ['canonical', 'noindex', 'nofollow', 'schemaJson'];

/**
 * Shared SEO editor for pages, posts and URL overrides: title, description,
 * keywords, Google and social previews, Open Graph fields, and an Advanced
 * section (canonical, robots, JSON-LD).
 */
export default function SeoFieldsCard<T extends FieldValues>({
  control: anyControl,
  heading = 'SEO',
  bare,
  url,
  fallback,
  live,
  imageFallbackLabel,
  disabled,
}: SeoFieldsCardProps<T>) {
  const control = anyControl as unknown as Control<SeoFields>;
  const uid = useId();
  const values = useWatch({ control }) as Partial<SeoFields>;
  const { errors } = useFormState({ control, name: ADVANCED });
  const [open, setOpen] = useState<boolean | null>(null);

  const hasAdvancedValues = !!(values.canonical || values.noindex || values.nofollow || values.schemaJson);
  const hasAdvancedErrors = ADVANCED.some((k) => !!errors[k]);
  const advancedOpen = (open ?? hasAdvancedValues) || hasAdvancedErrors;

  const fbTitle = fallback?.title || live?.title || '';
  const fbDescription = fallback?.description || live?.description || '';
  const fbImage = fallback?.image || live?.ogImage || '';
  const title = values.seoTitle?.trim() || fbTitle || 'Page title';
  const description = values.seoDescription?.trim() || fbDescription;
  const ogTitle = values.ogTitle?.trim() || title;
  const ogDescription = values.ogDescription?.trim() || description;
  const ogImage = values.ogImage?.trim() || fbImage;
  const pageUrl = `https://${url.host}${url.path}`;

  const body = (
    <Stack spacing={2.25}>
      <SeoTextField
        control={control}
        name="seoTitle"
        label="SEO title"
        max={SEO_LIMITS.seoTitle}
        soft={SEO_SOFT.title}
        placeholder={fbTitle || 'Defaults to the title'}
        helperText={currently(live?.title) || 'Shown as the blue link in Google. Best at 30–60 characters.'}
        disabled={disabled}
      />
      <SeoTextField
        control={control}
        name="seoDescription"
        label="Meta description"
        multiline
        minRows={3}
        max={SEO_LIMITS.seoDescription}
        soft={SEO_SOFT.description}
        placeholder={fbDescription || 'A one or two sentence summary of the page'}
        helperText={currently(live?.description) || 'The snippet under the link. Best at 70–160 characters.'}
        disabled={disabled}
      />
      <SeoTextField
        control={control}
        name="seoKeywords"
        label="Keywords"
        max={SEO_LIMITS.seoKeywords}
        placeholder={live?.keywords || 'eddm, direct mail, yard signs'}
        helperText={currently(live?.keywords) || 'Comma separated. Google ignores these; some other search and AI tools read them.'}
        disabled={disabled}
      />
      <GooglePreview host={url.host} path={url.path} title={title} description={description} />

      <Divider />
      <Typography variant="subtitle1" component="h3">
        Social sharing
      </Typography>
      <SeoTextField
        control={control}
        name="ogTitle"
        label="Social title"
        max={SEO_LIMITS.ogTitle}
        placeholder={title}
        helperText="Used by Facebook, LinkedIn, X and chat apps. Empty = the SEO title."
        disabled={disabled}
      />
      <SeoTextField
        control={control}
        name="ogDescription"
        label="Social description"
        multiline
        minRows={2}
        max={SEO_LIMITS.ogDescription}
        placeholder={description || undefined}
        helperText="Empty = the meta description."
        disabled={disabled}
      />
      <Box>
        <ImageField control={control} name="ogImage" label="Social share image" aspectRatio="1.91 / 1" disabled={disabled} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
          1200×630 px works everywhere. {fbImage ? `Empty = ${imageFallbackLabel ?? 'the current image'}.` : 'Empty = the site default image.'}
        </Typography>
      </Box>
      <SocialPreview host={url.host} title={ogTitle} description={ogDescription} image={ogImage} />

      <Accordion
        disableGutters
        expanded={advancedOpen}
        onChange={(_, v) => setOpen(v)}
        elevation={0}
        sx={{ border: `1px solid ${brand.ink100}`, borderRadius: '10px !important', '&::before': { display: 'none' } }}
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />} id={`${uid}-adv-h`} aria-controls={`${uid}-adv`}>
          <Box>
            <Typography sx={{ fontWeight: 600 }}>Advanced</Typography>
            <Typography variant="body2" color={hasAdvancedErrors ? 'error.main' : 'text.secondary'}>
              {hasAdvancedErrors ? 'Has a problem to fix' : 'Canonical URL, search engine indexing and structured data'}
            </Typography>
          </Box>
        </AccordionSummary>
        <AccordionDetails id={`${uid}-adv`}>
          <Stack spacing={2}>
            <Controller
              control={control}
              name="canonical"
              render={({ field, fieldState }) => (
                <TextField
                  fullWidth
                  label="Canonical URL"
                  name={field.name}
                  inputRef={field.ref}
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={live?.canonical || pageUrl}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message ?? (currently(live?.canonical) || 'Only set this when another URL holds the main copy of this content. Empty = this page.')}
                  disabled={disabled}
                />
              )}
            />
            <SwitchField control={control} name="noindex" title="Hide from search engines (noindex)" description="Search engines will drop this page from their results." />
            <SwitchField control={control} name="nofollow" title="Don't follow links (nofollow)" description="Search engines won't pass ranking credit through links on this page." />
            {live?.robots && (
              <Typography variant="body2" color="text.secondary">
                Currently: robots “{live.robots}”
              </Typography>
            )}
            <Controller
              control={control}
              name="schemaJson"
              render={({ field, fieldState }) => {
                const value = (field.value as string) ?? '';
                const problem = fieldState.error?.message ?? (value.trim() ? jsonProblem(value) : '');
                const canFormat = !!value.trim() && !jsonProblem(value);
                return (
                  <Box>
                    <TextField
                      fullWidth
                      multiline
                      minRows={6}
                      maxRows={18}
                      label="Structured data (JSON-LD)"
                      name={field.name}
                      inputRef={field.ref}
                      value={value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      placeholder={'{\n  "@context": "https://schema.org",\n  "@type": "Service",\n  "name": "…"\n}'}
                      error={!!problem}
                      disabled={disabled}
                      helperText={
                        <Box component="span" sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                          <span>{problem || 'Optional. Paste a JSON object or a list; it is added to the page as application/ld+json.'}</span>
                          <Box component="span" sx={{ flexShrink: 0 }}>
                            {value.length.toLocaleString()} / {SEO_LIMITS.schemaJson.toLocaleString()}
                          </Box>
                        </Box>
                      }
                      slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: mono, fontSize: 13 } } }}
                    />
                    <Button size="small" sx={{ mt: 0.5 }} disabled={!canFormat || disabled} onClick={() => field.onChange(JSON.stringify(JSON.parse(value), null, 2))}>
                      Format JSON
                    </Button>
                  </Box>
                );
              }}
            />
          </Stack>
        </AccordionDetails>
      </Accordion>
    </Stack>
  );

  if (bare) return body;
  return (
    <Card>
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
          {heading}
        </Typography>
        {body}
      </CardContent>
    </Card>
  );
}
