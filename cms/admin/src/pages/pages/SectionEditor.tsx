import { memo, useId } from 'react';
import { Controller, useFieldArray, useFormState, useWatch, type Control, type FieldPath, type UseFormGetValues, type UseFormSetValue } from 'react-hook-form';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Card,
  Chip,
  Collapse,
  Divider,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import FormTextField from '../../components/FormTextField';
import ImageField from '../../components/ImageField';
import RichEditor from '../../components/RichEditor';
import HtmlSectionFields from './HtmlSectionFields';
import { AiIconButton } from '../../components/ai/AiButtons';
import { brand } from '../../theme';
import type { PageForm } from './pageForm';
import { SECTION_META } from './sectionMeta';
import { BACKGROUNDS, emptyItem, ITEM_LIMITS, LIMITS, sectionSummary, type SectionForm, type SectionType } from './sections';

type P = FieldPath<PageForm>;

const LINK_HELP = 'A path like /contact-us/ or a full https:// link';

interface Option {
  value: string | number;
  label: string;
}

function SelectField({ control, name, label, options, helperText }: { control: Control<PageForm>; name: P; label: string; options: Option[]; helperText?: string }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <TextField
          select
          fullWidth
          label={label}
          name={field.name}
          inputRef={field.ref}
          value={field.value ?? ''}
          onChange={(e) => {
            const opt = options.find((o) => String(o.value) === e.target.value);
            field.onChange(opt ? opt.value : e.target.value);
          }}
          onBlur={field.onBlur}
          error={!!fieldState.error}
          helperText={fieldState.error?.message ?? helperText}
        >
          {options.map((o) => (
            <MenuItem key={o.value} value={o.value}>
              {o.label}
            </MenuItem>
          ))}
        </TextField>
      )}
    />
  );
}

/** Button text + link side by side. The schema makes each one require the other. */
function ButtonFields({ control, prefix, label, link, title }: { control: Control<PageForm>; prefix: string; label: string; link: string; title: string }) {
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 5 }}>
          <FormTextField control={control} name={`${prefix}.${label}` as P} label="Button text" counter={LIMITS.buttonLabel} />
        </Grid>
        <Grid size={{ xs: 12, sm: 7 }}>
          <FormTextField control={control} name={`${prefix}.${link}` as P} label="Button link" placeholder="/contact-us/" helperText={LINK_HELP} />
        </Grid>
      </Grid>
    </Box>
  );
}

function BodyEditor({
  control,
  name,
  label,
  editorKey,
  getValues,
  setValue,
}: {
  control: Control<PageForm>;
  name: P;
  label: string;
  editorKey: string;
  getValues: UseFormGetValues<PageForm>;
  setValue: UseFormSetValue<PageForm>;
}) {
  const { isSubmitted } = useFormState({ control, name });
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {label}
      </Typography>
      <Controller
        control={control}
        name={name}
        render={({ field, fieldState }) => (
          <RichEditor
            key={editorKey}
            minHeight={180}
            ariaLabel={label}
            initialContent={(getValues(name) as string) ?? ''}
            onChange={(html) => setValue(name, html, { shouldDirty: true, shouldValidate: fieldState.isTouched || isSubmitted })}
            onBlur={field.onBlur}
            error={!!fieldState.error}
            helperText={fieldState.error?.message}
          />
        )}
      />
    </Box>
  );
}

const COLUMN_OPTIONS: Option[] = [
  { value: 2, label: '2 per row' },
  { value: 3, label: '3 per row' },
  { value: 4, label: '4 per row' },
];

/** Repeater rows (cards, figures, questions, images) with add / remove / reorder. */
function ItemsEditor({ control, index, type }: { control: Control<PageForm>; index: number; type: SectionType }) {
  const name = `sections.${index}.items` as const;
  const { fields, append, remove, move } = useFieldArray<PageForm, typeof name, '_key'>({ control, name, keyName: '_key' });
  const { errors } = useFormState({ control, name });
  const limits = ITEM_LIMITS[type]!;
  const itemsError = errors.sections?.[index]?.items as { message?: string; root?: { message?: string } } | undefined;
  const arrayMessage = itemsError?.message ?? itemsError?.root?.message;
  const Noun = limits.noun.charAt(0).toUpperCase() + limits.noun.slice(1);

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {limits.plural.charAt(0).toUpperCase() + limits.plural.slice(1)} ({fields.length} of up to {limits.max})
      </Typography>
      {arrayMessage && (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          {arrayMessage}
        </Alert>
      )}
      <Stack spacing={1.5}>
        {fields.map((item, i) => {
          const p = `${name}.${i}`;
          return (
            <Box key={item._key} role="group" aria-label={`${Noun} ${i + 1}`} sx={{ border: `1px solid ${brand.ink100}`, borderRadius: 2.5, p: { xs: 1.5, sm: 2 }, bgcolor: brand.ink50 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1.5 }}>
                <Typography sx={{ fontWeight: 700, flex: 1 }}>
                  {Noun} {i + 1}
                </Typography>
                <Tooltip title="Move up">
                  <span>
                    <IconButton size="small" aria-label={`Move ${limits.noun} ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                      <ArrowUpwardIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Move down">
                  <span>
                    <IconButton size="small" aria-label={`Move ${limits.noun} ${i + 1} down`} disabled={i === fields.length - 1} onClick={() => move(i, i + 1)}>
                      <ArrowDownwardIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title={fields.length <= limits.min ? `Keep at least ${limits.min}` : 'Remove'}>
                  <span>
                    <IconButton size="small" aria-label={`Remove ${limits.noun} ${i + 1}`} disabled={fields.length <= limits.min} onClick={() => remove(i)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
              {type === 'cards' && (
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, md: 7 }}>
                    <Stack spacing={2}>
                      <FormTextField control={control} name={`${p}.title` as P} label="Title" required counter={LIMITS.cardTitle} />
                      <FormTextField control={control} name={`${p}.text` as P} label="Text" multiline minRows={2} counter={LIMITS.cardText} />
                      <Grid container spacing={2}>
                        <Grid size={{ xs: 12, sm: 5 }}>
                          <FormTextField control={control} name={`${p}.linkLabel` as P} label="Link text" counter={LIMITS.buttonLabel} placeholder="Learn more" />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 7 }}>
                          <FormTextField control={control} name={`${p}.href` as P} label="Link" placeholder="/services/yard-signs/" helperText={LINK_HELP} />
                        </Grid>
                      </Grid>
                    </Stack>
                  </Grid>
                  <Grid size={{ xs: 12, md: 5 }}>
                    <ImageField control={control} name={`${p}.image` as P} altName={`${p}.imageAlt` as P} label="Card image (optional)" aspectRatio="4 / 3" compact />
                  </Grid>
                </Grid>
              )}
              {type === 'stats' && (
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <FormTextField control={control} name={`${p}.value` as P} label="Value" required placeholder="10,000+" counter={LIMITS.statValue} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 8 }}>
                    <FormTextField control={control} name={`${p}.label` as P} label="Label" required placeholder="Orders printed" counter={LIMITS.statLabel} />
                  </Grid>
                </Grid>
              )}
              {type === 'faq' && (
                <Stack spacing={2}>
                  <FormTextField control={control} name={`${p}.question` as P} label="Question" required counter={LIMITS.question} />
                  <FormTextField control={control} name={`${p}.answer` as P} label="Answer" required multiline minRows={3} counter={LIMITS.answer} />
                </Stack>
              )}
              {type === 'gallery' && (
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <ImageField control={control} name={`${p}.src` as P} label="Image" required aspectRatio="4 / 3" compact />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <Stack spacing={2}>
                      <FormTextField control={control} name={`${p}.alt` as P} label="Alt text" counter={LIMITS.alt} helperText="Describes the image for screen readers" />
                      <FormTextField control={control} name={`${p}.caption` as P} label="Caption (optional)" counter={LIMITS.caption} />
                    </Stack>
                  </Grid>
                </Grid>
              )}
            </Box>
          );
        })}
      </Stack>
      <Button
        startIcon={<AddIcon />}
        onClick={() => append(emptyItem(type), { shouldFocus: false })}
        disabled={fields.length >= limits.max}
        sx={{ mt: 1.5 }}
      >
        Add {limits.noun}
      </Button>
    </Box>
  );
}

function TypeFields({
  type,
  index,
  control,
  editorKey,
  getValues,
  setValue,
}: {
  type: SectionType;
  index: number;
  control: Control<PageForm>;
  editorKey: string;
  getValues: UseFormGetValues<PageForm>;
  setValue: UseFormSetValue<PageForm>;
}) {
  const s = `sections.${index}`;
  const f = (k: string) => `${s}.${k}` as P;
  const eyebrow = <FormTextField control={control} name={f('eyebrow')} label="Eyebrow (optional)" counter={LIMITS.eyebrow} helperText="Short label shown above the heading" />;
  const heading = (required: boolean) => <FormTextField control={control} name={f('heading')} label={required ? 'Heading' : 'Heading (optional)'} required={required} counter={LIMITS.heading} />;
  const body = (label: string) => <BodyEditor control={control} name={f('body')} label={label} editorKey={editorKey} getValues={getValues} setValue={setValue} />;

  switch (type) {
    case 'hero':
      return (
        <Stack spacing={2.5}>
          {eyebrow}
          {heading(true)}
          <FormTextField control={control} name={f('subheading')} label="Subheading (optional)" multiline minRows={2} counter={LIMITS.subheading} />
          <SelectField control={control} name={f('align')} label="Text alignment" options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centred' }]} />
          <ButtonFields control={control} prefix={s} label="primaryLabel" link="primaryHref" title="Main button (optional)" />
          <ButtonFields control={control} prefix={s} label="secondaryLabel" link="secondaryHref" title="Second button (optional)" />
          <ImageField control={control} name={f('image')} altName={f('imageAlt')} label="Image (optional)" defaultAlt={() => (getValues(f('heading')) as string) || ''} />
        </Stack>
      );
    case 'richText':
      return (
        <Stack spacing={2.5}>
          {heading(false)}
          {body('Content')}
          <SelectField control={control} name={f('width')} label="Width" options={[{ value: 'narrow', label: 'Narrow (easier to read)' }, { value: 'wide', label: 'Wide' }]} />
        </Stack>
      );
    case 'imageText':
      return (
        <Stack spacing={2.5}>
          {eyebrow}
          {heading(true)}
          {body('Text')}
          <ImageField control={control} name={f('image')} altName={f('imageAlt')} label="Image" required defaultAlt={() => (getValues(f('heading')) as string) || ''} />
          <SelectField control={control} name={f('imagePosition')} label="Image position" options={[{ value: 'right', label: 'Image on the right' }, { value: 'left', label: 'Image on the left' }]} helperText="On phones the image always shows first" />
          <ButtonFields control={control} prefix={s} label="ctaLabel" link="ctaHref" title="Button (optional)" />
        </Stack>
      );
    case 'cards':
      return (
        <Stack spacing={2.5}>
          {eyebrow}
          {heading(false)}
          <FormTextField control={control} name={f('intro')} label="Intro (optional)" multiline minRows={2} counter={LIMITS.intro} />
          <SelectField control={control} name={f('columns')} label="Cards per row on large screens" options={COLUMN_OPTIONS} />
          <ItemsEditor control={control} index={index} type="cards" />
        </Stack>
      );
    case 'stats':
      return (
        <Stack spacing={2.5}>
          {heading(false)}
          <ItemsEditor control={control} index={index} type="stats" />
        </Stack>
      );
    case 'cta':
      return (
        <Stack spacing={2.5}>
          {heading(true)}
          <FormTextField control={control} name={f('text')} label="Text (optional)" multiline minRows={2} counter={LIMITS.text} />
          <ButtonFields control={control} prefix={s} label="primaryLabel" link="primaryHref" title="Main button (optional)" />
          <ButtonFields control={control} prefix={s} label="secondaryLabel" link="secondaryHref" title="Second button (optional)" />
        </Stack>
      );
    case 'faq':
      return (
        <Stack spacing={2.5}>
          {heading(false)}
          <FormTextField control={control} name={f('intro')} label="Intro (optional)" multiline minRows={2} counter={LIMITS.intro} />
          <ItemsEditor control={control} index={index} type="faq" />
        </Stack>
      );
    case 'gallery':
      return (
        <Stack spacing={2.5}>
          {heading(false)}
          <SelectField control={control} name={f('columns')} label="Images per row on large screens" options={COLUMN_OPTIONS} />
          <ItemsEditor control={control} index={index} type="gallery" />
        </Stack>
      );
    case 'html':
      return (
        <HtmlSectionFields
          index={index}
          control={control}
          getValues={getValues}
          setValue={setValue}
          editorKey={editorKey}
          locked={!!getValues(`sections.${index}.locked`)}
        />
      );
    case 'video':
      return (
        <Stack spacing={2.5}>
          {heading(false)}
          <FormTextField control={control} name={f('url')} label="Video link" required placeholder="https://www.youtube.com/watch?v=…" helperText="Paste a YouTube or Vimeo link" />
          <FormTextField control={control} name={f('caption')} label="Caption (optional)" counter={LIMITS.videoCaption} />
        </Stack>
      );
  }
}

export interface SectionEditorProps {
  index: number;
  total: number;
  control: Control<PageForm>;
  getValues: UseFormGetValues<PageForm>;
  setValue: UseFormSetValue<PageForm>;
  /** Remount key for rich-text editors (changes when the page is loaded or saved). */
  editorKey: string;
  expanded: boolean;
  onToggle: () => void;
  onMove: (to: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  canDuplicate: boolean;
  /** Edit this section with AI (feature pages.ai); omitted for locked sections. */
  onAi?: () => void;
}

function SectionEditor({ index, total, control, getValues, setValue, editorKey, expanded, onToggle, onMove, onDuplicate, onDelete, canDuplicate, onAi }: SectionEditorProps) {
  const uid = useId();
  const bodyId = `${uid}-body`;
  const section = useWatch({ control, name: `sections.${index}` }) as SectionForm | undefined;
  const { errors } = useFormState({ control, name: `sections.${index}` });
  const hasError = !!errors.sections?.[index];
  if (!section) return null;
  const meta = SECTION_META[section.type];
  const Icon = meta.Icon;
  const isHtml = section.type === 'html';
  const title = isHtml ? section.label?.trim() || 'Imported section' : meta.label;
  const locked = isHtml && !!section.locked;
  const summary = sectionSummary(section);
  const n = index + 1;
  const hidden = !!section.hidden;

  return (
    <Card
      data-section-index={index}
      sx={{
        borderColor: hasError ? 'error.main' : hidden ? brand.ink200 : undefined,
        borderStyle: hidden ? 'dashed' : 'solid',
        bgcolor: hidden ? brand.ink50 : undefined,
        overflow: 'visible',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, p: { xs: 1.5, sm: 2 } }}>
        <Typography component="h3" sx={{ flex: '1 1 240px', minWidth: 0, m: 0 }}>
          <ButtonBase
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={bodyId}
            sx={{ width: '100%', justifyContent: 'flex-start', textAlign: 'left', gap: 1.5, borderRadius: 2, p: 0.5, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
          >
            <ExpandMoreIcon sx={{ transition: 'transform 150ms', transform: expanded ? 'rotate(180deg)' : 'none', color: 'text.secondary', flexShrink: 0 }} />
            <Box
              aria-hidden
              sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', flexShrink: 0, bgcolor: hidden ? brand.ink100 : brand.redTint, color: hidden ? 'text.secondary' : 'primary.main' }}
            >
              <Icon />
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography component="span" sx={{ fontWeight: 700 }}>
                  {n}. {title}
                </Typography>
                {locked && <Chip size="small" label="Not editable" variant="outlined" icon={<LockOutlinedIcon />} />}
                {hidden && <Chip size="small" label="Hidden" variant="outlined" icon={<VisibilityOffOutlinedIcon />} />}
                {hasError && <Chip size="small" label="Needs attention" color="error" variant="outlined" />}
              </Box>
              <Typography component="span" variant="body2" color="text.secondary" noWrap sx={{ display: 'block' }}>
                {summary || 'No heading yet'}
              </Typography>
            </Box>
          </ButtonBase>
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, ml: 'auto' }}>
          {onAi && <AiIconButton feature="pages.ai" label={`Edit section ${n} with AI`} onClick={onAi} />}
          <Tooltip title="Move up">
            <span>
              <IconButton aria-label={`Move section ${n} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
                <ArrowUpwardIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Move down">
            <span>
              <IconButton aria-label={`Move section ${n} down`} disabled={index === total - 1} onClick={() => onMove(index + 1)}>
                <ArrowDownwardIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={hidden ? 'Show on the page' : 'Hide from the page'}>
            <IconButton
              aria-label={hidden ? `Show section ${n} on the page` : `Hide section ${n} from the page`}
              aria-pressed={hidden}
              onClick={() => setValue(`sections.${index}.hidden`, !hidden, { shouldDirty: true })}
            >
              {hidden ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Tooltip title="Duplicate">
            <span>
              <IconButton aria-label={`Duplicate section ${n}`} disabled={!canDuplicate} onClick={onDuplicate}>
                <ContentCopyOutlinedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Delete">
            <IconButton aria-label={`Delete section ${n}`} onClick={onDelete} sx={{ '&:hover': { color: 'primary.main' } }}>
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>
      <Collapse in={expanded} unmountOnExit>
        <Box id={bodyId} role="region" aria-label={`Section ${n}: ${title}`}>
          <Divider />
          <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
            <TypeFields type={section.type} index={index} control={control} editorKey={editorKey} getValues={getValues} setValue={setValue} />
            {!isHtml && (
              <>
            <Divider sx={{ my: 2.5 }} />
            <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
              Section settings
            </Typography>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <SelectField control={control} name={`sections.${index}.background`} label="Background" options={BACKGROUNDS} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField
                  control={control}
                  name={`sections.${index}.anchor`}
                  label="Anchor id (optional)"
                  placeholder="pricing"
                  helperText="Lets links jump here, e.g. /your-page/#pricing"
                  onChange={(e) => {
                    const lower = e.target.value.toLowerCase();
                    if (lower !== e.target.value) setValue(`sections.${index}.anchor`, lower, { shouldDirty: true, shouldValidate: true });
                  }}
                  counter={LIMITS.anchor}
                />
              </Grid>
            </Grid>
              </>
            )}
            {errors.sections?.[index]?.id?.message && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {errors.sections[index]?.id?.message}
              </Alert>
            )}
          </Box>
        </Box>
      </Collapse>
    </Card>
  );
}

export default memo(SectionEditor);
