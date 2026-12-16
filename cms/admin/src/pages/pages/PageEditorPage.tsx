import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Link as RouterLink, useBlocker, useNavigate, useParams, type BlockerFunction } from 'react-router-dom';
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  InputAdornment,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import WebOutlinedIcon from '@mui/icons-material/WebOutlined';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import FormTextField from '../../components/FormTextField';
import SeoFieldsCard from '../../components/seo/SeoFieldsCard';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { useFeature } from '../../features/FeaturesContext';
import { api, errorMessage } from '../../api/client';
import type { CmsPage, PageStatus } from '../../types';
import { formatDateTime, slugify, timeAgo } from '../../utils/format';
import { FORM_MODES } from '../../utils/forms';
import { brand } from '../../theme';
import {
  applyPageServerErrors,
  emptyPage,
  formToInput,
  PAGE_LIMITS,
  pageSchema,
  pageToForm,
  publicUrl, previewUrl,
  siteHost,
  SITES,
  type PageForm,
} from './pageForm';
import { ADDABLE_TYPES, MAX_SECTIONS, newSection, newSectionId, normalizeSection, sectionSummary, type SectionForm, type SectionType } from './sections';
import HistoryTools from '../../components/history/HistoryTools';
import { useSite } from '../../features/SiteContext';
import AiPageEditButton, { AiPageEditDialog, type AiPageInput, type AiPageResult } from '../../components/ai/AiPageEditButton';
import { SECTION_META } from './sectionMeta';
import SectionEditor from './SectionEditor';

function SideCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
          {title}
        </Typography>
        {children}
      </CardContent>
    </Card>
  );
}

/** Indexes of sections that have a validation error. */
function sectionErrorIndexes(errors: FieldErrors<PageForm>): number[] {
  const list = errors.sections as unknown as Record<string, unknown> | undefined;
  if (!list) return [];
  return Object.keys(list)
    .filter((k) => /^\d+$/.test(k) && list[k])
    .map(Number);
}

export default function PageEditorPage() {
  const { site: currentSite } = useSite();
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const notify = useNotify();
  // This form-based editor is the "Legacy editor"; the visual one is pages/live/LiveEditorPage.
  const liveOn = useFeature('pages.liveEditor');
  const legacyOn = useFeature('pages.legacyEditor');
  const [askLive, setAskLive] = useState(false);

  const [page, setPage] = useState<CmsPage | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [slugEdited, setSlugEdited] = useState(!isNew);
  const [editorKey, setEditorKey] = useState('new');
  const [saving, setSaving] = useState<PageStatus | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [addAt, setAddAt] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<number | null>(null);
  const bypassBlock = useRef(false);
  const skipLoadFor = useRef<string | null>(null);
  // Set when AI changes were applied: the next save is recorded as an AI edit in the history.
  const aiEdited = useRef(false);
  const [aiSection, setAiSection] = useState<string | null>(null);

  const { control, handleSubmit, reset, setValue, setError, getValues, formState } = useForm<PageForm>({
    ...FORM_MODES,
    resolver: yupResolver(pageSchema) as unknown as Resolver<PageForm>,
    defaultValues: { ...emptyPage(), site: currentSite },
  });
  const { isDirty } = formState;
  const { fields, insert, remove, move, replace } = useFieldArray<PageForm, 'sections', '_key'>({ control, name: 'sections', keyName: '_key' });

  const title = useWatch({ control, name: 'title' });
  const slug = useWatch({ control, name: 'slug' });
  const site = useWatch({ control, name: 'site' });

  useEffect(() => {
    bypassBlock.current = false;
    aiEdited.current = false;
    if (isNew) {
      setPage(null);
      setSlugEdited(false);
      reset({ ...emptyPage(), site: currentSite });
      setExpanded(new Set());
      setEditorKey('new');
      setLoading(false);
      return;
    }
    if (skipLoadFor.current === id) {
      skipLoadFor.current = null;
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(null);
    api
      .get<{ page: CmsPage }>(`/pages/${id}`)
      .then(({ page }) => {
        if (!active) return;
        setPage(page);
        reset(pageToForm(page));
        setSlugEdited(true);
        setExpanded(new Set());
        setEditorKey(`${page.id}:${page.updatedAt}`);
      })
      .catch((err) => active && setLoadError(errorMessage(err, 'Could not load this page.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, isNew, reset]);

  // Auto-generate the URL from the title until it is edited by hand.
  useEffect(() => {
    if (slugEdited) return;
    const next = slugify(title ?? '');
    if (next !== getValues('slug')) setValue('slug', next, { shouldDirty: true, shouldValidate: formState.touchedFields.slug || formState.isSubmitted });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, slugEdited]);

  // Unsaved changes: block in-app navigation and warn on tab close.
  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) => isDirty && !bypassBlock.current && currentLocation.pathname !== nextLocation.pathname,
      [isDirty],
    ),
  );
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  /** Open the sections with errors and bring the first problem into view. */
  const revealErrors = (indexes: number[]) => {
    if (indexes.length) {
      const ids = getValues('sections').map((s) => s.id);
      setExpanded((prev) => {
        const next = new Set(prev);
        indexes.forEach((i) => ids[i] && next.add(ids[i]));
        return next;
      });
    }
    window.setTimeout(() => {
      const field = document.querySelector<HTMLElement>('form [aria-invalid="true"]');
      const target = field ?? (indexes.length ? document.querySelector<HTMLElement>(`[data-section-index="${Math.min(...indexes)}"]`) : null);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      field?.focus({ preventScroll: true });
    }, 250);
  };

  const submit = (target: PageStatus, after?: (saved: CmsPage) => void) =>
    handleSubmit(
      async (values) => {
        setFormError(null);
        setSaving(target);
        const payload = formToInput({ ...values, status: target });
        try {
          const headers = { 'X-PF-Editor': aiEdited.current ? 'ai' : 'legacy' };
          const res = isNew ? await api.post<{ page: CmsPage }>('/pages', payload, headers) : await api.put<{ page: CmsPage }>(`/pages/${id}`, payload, headers);
          aiEdited.current = false;
          const saved = res.page;
          setPage(saved);
          reset(pageToForm(saved));
          setSlugEdited(true);
          setEditorKey(`${saved.id}:${saved.updatedAt}`);
          notify(target === 'published' ? (page?.status === 'published' ? 'Page updated' : 'Page published') : 'Draft saved');
          if (isNew) {
            skipLoadFor.current = saved.id;
            bypassBlock.current = true;
            navigate(`/pages/${saved.id}`, { replace: true });
          }
          after?.(saved);
        } catch (err) {
          const applied = applyPageServerErrors(err, setError);
          if (applied) {
            notify('Please fix the highlighted fields', 'error');
            revealErrors(applied.sections);
          } else {
            setFormError(errorMessage(err, 'Could not save the page.'));
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        } finally {
          setSaving(null);
        }
      },
      (errors) => {
        notify('Please fix the highlighted fields', 'error');
        revealErrors(sectionErrorIndexes(errors));
      },
    )();

  const toggle = useCallback(
    (sectionId: string) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(sectionId)) next.delete(sectionId);
        else next.add(sectionId);
        return next;
      }),
    [],
  );

  const addSection = (type: SectionType) => {
    const at = addAt ?? fields.length;
    const section = newSection(type);
    insert(at, section, { shouldFocus: false });
    setExpanded((prev) => new Set(prev).add(section.id));
    setAddAt(null);
    window.setTimeout(() => document.querySelector(`[data-section-index="${at}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  };

  const duplicateSection = (index: number) => {
    const copy: SectionForm = { ...structuredClone(getValues(`sections.${index}`)), id: newSectionId() };
    insert(index + 1, copy, { shouldFocus: false });
    setExpanded((prev) => new Set(prev).add(copy.id));
    notify('Section duplicated');
  };

  // Legacy editor switched off: existing pages open in the live editor.
  if (!isNew && !legacyOn && liveOn) return <Navigate to={`/pages/${id}/live`} replace />;
  if (loading) return <LoadingScreen />;
  if (loadError)
    return (
      <Stack spacing={2} sx={{ maxWidth: 560 }}>
        <Alert severity="error">{loadError}</Alert>
        <Button component={RouterLink} to="/pages" startIcon={<ArrowBackIcon />} sx={{ alignSelf: 'flex-start' }}>
          Back to pages
        </Button>
      </Stack>
    );

  const isPublished = page?.status === 'published';
  const busy = saving !== null;
  const host = siteHost(site);
  const full = fields.length >= MAX_SECTIONS;
  const allOpen = fields.length > 0 && fields.every((f) => expanded.has(f.id));
  const deleting = toDelete !== null ? getValues(`sections.${toDelete}`) : null;

  /** The page as the API stores it, for the AI. */
  const getAiPage = (): AiPageInput => {
    const v = formToInput(getValues());
    return { title: v.title, site: v.site, slug: v.slug, seoTitle: v.seoTitle, seoDescription: v.seoDescription, sections: v.sections };
  };
  const applyAi = (r: AiPageResult) => {
    const opts = { shouldDirty: true };
    if (r.page.title && r.page.title !== getValues('title')) setValue('title', r.page.title, opts);
    if (r.page.seoTitle !== getValues('seoTitle')) setValue('seoTitle', r.page.seoTitle ?? '', opts);
    if (r.page.seoDescription !== getValues('seoDescription')) setValue('seoDescription', r.page.seoDescription ?? '', opts);
    replace(r.page.sections.map((s) => normalizeSection(s)).filter((s): s is SectionForm => !!s));
    setEditorKey(`ai:${Date.now()}`);
    setExpanded((prev) => new Set([...prev, ...r.changedSectionIds]));
    aiEdited.current = true;
    notify('AI changes applied. Review them, then save.');
  };

  const actionButtons = (
    <>
      <Button
        variant="outlined"
        color="secondary"
        disabled={busy}
        onClick={() => submit('draft')}
        startIcon={saving === 'draft' ? <CircularProgress size={16} color="inherit" /> : undefined}
      >
        {isPublished ? 'Unpublish (save as draft)' : 'Save draft'}
      </Button>
      <Button
        variant="contained"
        disabled={busy}
        onClick={() => submit('published')}
        startIcon={saving === 'published' ? <CircularProgress size={16} color="inherit" /> : undefined}
      >
        {isPublished ? 'Update' : 'Publish'}
      </Button>
    </>
  );

  const addBetween = (at: number) => (
    <Box sx={{ display: 'flex', justifyContent: 'center', my: -0.5 }}>
      <Tooltip title="Add a section here">
        <span>
          <IconButton
            size="small"
            disabled={full}
            aria-label={`Add a section at position ${at + 1}`}
            onClick={() => setAddAt(at)}
            sx={{ border: `1px dashed ${brand.ink200}`, bgcolor: 'background.paper', '&:hover': { color: 'primary.main', borderColor: 'primary.main' } }}
          >
            <AddIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  );

  return (
    <Box component="form" noValidate onSubmit={(e) => e.preventDefault()}>
      <Box sx={{ display: 'flex', alignItems: { xs: 'flex-start', md: 'center' }, flexDirection: { xs: 'column', md: 'row' }, gap: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
          <IconButton component={RouterLink} to="/pages" aria-label="Back to pages">
            <ArrowBackIcon />
          </IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h4" component="h1" noWrap>
                {isNew ? 'New page' : 'Edit page'}
              </Typography>
              {page && <StatusChip status={page.status} />}
              <Chip size="small" label="Legacy editor" color="secondary" variant="outlined" />
              {page?.source && <Chip size="small" label="Replaces built-in page" color="info" variant="outlined" />}
              {isDirty && <Chip size="small" label="Unsaved changes" color="warning" variant="outlined" />}
            </Box>
            {page && (
              <Typography variant="body2" color="text.secondary">
                Last saved {timeAgo(page.updatedAt)} · {page.sectionCount} section{page.sectionCount === 1 ? '' : 's'}
              </Typography>
            )}
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {isPublished && (
            <Button href={publicUrl(page.site, page.slug)} target="_blank" rel="noopener" color="secondary" endIcon={<OpenInNewIcon />}>
              View live
              <Box component="span" sx={visuallyHidden}>
                (opens in a new tab)
              </Box>
            </Button>
          )}
          {liveOn && page && (
            <Button
              color="secondary"
              variant="outlined"
              startIcon={<WebOutlinedIcon />}
              disabled={busy}
              onClick={() => (isDirty ? setAskLive(true) : navigate(`/pages/${page.id}/live`))}
            >
              Open live editor
            </Button>
          )}
          <AiPageEditButton getPage={getAiPage} onApply={applyAi} />
          <HistoryTools
            entity="page"
            id={page?.id}
            dirty={isDirty}
            refreshKey={page?.updatedAt}
            onReplaced={(doc) => {
              const next = doc as CmsPage;
              setPage(next);
              reset(pageToForm(next));
              setExpanded(new Set());
              setEditorKey(`${next.id}:${next.updatedAt}`);
            }}
          />
          {actionButtons}
        </Box>
      </Box>

      {formError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {formError}
        </Alert>
      )}
      {page?.source && (
        <Alert severity="info" sx={{ mb: 2 }}>
          This page was imported from the built-in page <strong>{host}{page.source.path}</strong>. Once published, this CMS version is served instead of the
          built-in one. To bring back the original, set this page to draft or delete it.
        </Alert>
      )}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Stack spacing={2.5}>
            <Card>
              <CardContent sx={{ p: 2.5 }}>
                <Stack spacing={2.5}>
                  <FormTextField control={control} name="title" label="Title" required counter={PAGE_LIMITS.title} slotProps={{ htmlInput: { style: { fontSize: 20, fontWeight: 600 } } }} />
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Controller
                        control={control}
                        name="site"
                        render={({ field, fieldState }) => (
                          <TextField
                            select
                            fullWidth
                            label="Website"
                            {...field}
                            disabled={!isNew}
                            error={!!fieldState.error}
                            helperText={fieldState.error?.message ?? (isNew ? undefined : 'Cannot be changed after creating')}
                          >
                            {SITES.map((s) => (
                              <MenuItem key={s.value} value={s.value}>
                                {s.label}
                              </MenuItem>
                            ))}
                          </TextField>
                        )}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 8 }}>
                      <FormTextField
                        control={control}
                        name="slug"
                        label="Page URL"
                        onChange={(e) => {
                          setSlugEdited(true);
                          const lower = e.target.value.toLowerCase().replace(/\s+/g, '-');
                          if (lower !== e.target.value) setValue('slug', lower, { shouldDirty: true, shouldValidate: true });
                        }}
                        helperText={slug ? `${host}/${slug}/` : `Empty = the ${host} home page`}
                        slotProps={{
                          input: {
                            startAdornment: (
                              <InputAdornment position="start" sx={{ mr: 0.25 }}>
                                {host}/
                              </InputAdornment>
                            ),
                            endAdornment: (
                              <InputAdornment position="end">
                                /
                                <Tooltip title="Generate from title">
                                  <IconButton
                                    size="small"
                                    edge="end"
                                    aria-label="Generate the URL from the title"
                                    sx={{ ml: 0.5 }}
                                    onClick={() => {
                                      setSlugEdited(false);
                                      setValue('slug', slugify(getValues('title')), { shouldDirty: true, shouldValidate: true });
                                    }}
                                  >
                                    <AutorenewIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </InputAdornment>
                            ),
                          },
                        }}
                      />
                    </Grid>
                  </Grid>
                </Stack>
              </CardContent>
            </Card>

            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
              <Box>
                <Typography variant="h5" component="h2">
                  Sections
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  The page shows these blocks from top to bottom.
                </Typography>
              </Box>
              {fields.length > 0 && (
                <Button
                  size="small"
                  color="secondary"
                  startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />}
                  onClick={() => setExpanded(allOpen ? new Set() : new Set(fields.map((f) => f.id)))}
                >
                  {allOpen ? 'Collapse all' : 'Expand all'}
                </Button>
              )}
            </Box>

            {fields.length === 0 && (
              <Card sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center', borderStyle: 'dashed', borderColor: brand.ink200 }}>
                <Typography sx={{ fontWeight: 700 }}>This page has no sections yet</Typography>
                <Typography color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
                  Start with a hero, then add text, cards, FAQs and more.
                </Typography>
                <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAddAt(0)}>
                  Add section
                </Button>
              </Card>
            )}

            {fields.map((field, index) => (
              <Box key={field._key}>
                {index > 0 && <Box sx={{ mb: 2.5 }}>{addBetween(index)}</Box>}
                <SectionEditor
                  index={index}
                  total={fields.length}
                  control={control}
                  getValues={getValues}
                  setValue={setValue}
                  editorKey={editorKey}
                  expanded={expanded.has(field.id)}
                  onToggle={() => toggle(field.id)}
                  onMove={(to) => move(index, to)}
                  onDuplicate={() => duplicateSection(index)}
                  onDelete={() => setToDelete(index)}
                  onAi={field.type === 'html' && field.locked ? undefined : () => setAiSection(field.id)}
                  canDuplicate={!full && !(field.type === 'html' && field.locked)}
                />
              </Box>
            ))}

            {fields.length > 0 && (
              <Box>
                <Button variant="outlined" color="secondary" startIcon={<AddIcon />} onClick={() => setAddAt(fields.length)} disabled={full} fullWidth sx={{ py: 1.5, borderStyle: 'dashed' }}>
                  Add section
                </Button>
                {full && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    A page can have up to {MAX_SECTIONS} sections.
                  </Typography>
                )}
              </Box>
            )}
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <Stack spacing={2.5} sx={{ position: { lg: 'sticky' }, top: { lg: 88 } }}>
            <SideCard title="Publishing">
              <Stack spacing={2}>
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <TextField select label="Status" {...field} fullWidth helperText="The buttons below also set this when saving.">
                      <MenuItem value="draft">Draft</MenuItem>
                      <MenuItem value="published">Published</MenuItem>
                    </TextField>
                  )}
                />
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', '& > *': { flex: 1 } }}>{actionButtons}</Box>
                <Box>
                  <Button
                    fullWidth
                    color="secondary"
                    variant="text"
                    endIcon={<OpenInNewIcon />}
                    disabled={!page}
                    href={page ? previewUrl(page.id) : '#'}
                    target="_blank"
                    rel="noopener"
                  >
                    Preview
                    <Box component="span" sx={visuallyHidden}>
                      (opens in a new tab)
                    </Box>
                  </Button>
                  <Typography variant="body2" color={page && isDirty ? 'warning.main' : 'text.secondary'} sx={{ mt: 0.5 }}>
                    {!page
                      ? 'Save the page once to preview it.'
                      : isDirty
                        ? 'You have unsaved changes. The preview shows the last saved version.'
                        : 'Shows the saved version, including drafts, to signed-in admins.'}
                  </Typography>
                  {page?.site === 'shop' && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                      Shop previews may ask you to sign in on shop.print-fast.com.
                    </Typography>
                  )}
                </Box>
              </Stack>
            </SideCard>

            <SeoFieldsCard control={control} url={{ host, path: slug ? `/${slug}/` : '/' }} fallback={{ title }} />

            {page && (
              <SideCard title="Details">
                <Stack spacing={0.75}>
                  <Typography variant="body2">
                    <Box component="span" sx={{ color: 'text.secondary' }}>Updated: </Box>
                    {formatDateTime(page.updatedAt)}
                  </Typography>
                  <Typography variant="body2">
                    <Box component="span" sx={{ color: 'text.secondary' }}>Created: </Box>
                    {formatDateTime(page.createdAt)}
                  </Typography>
                  {page.publishedAt && (
                    <Typography variant="body2">
                      <Box component="span" sx={{ color: 'text.secondary' }}>First published: </Box>
                      {formatDateTime(page.publishedAt)}
                    </Typography>
                  )}
                  {page.source && (
                    <Typography variant="body2">
                      <Box component="span" sx={{ color: 'text.secondary' }}>Imported: </Box>
                      {formatDateTime(page.source.importedAt)}
                    </Typography>
                  )}
                </Stack>
              </SideCard>
            )}
          </Stack>
        </Grid>
      </Grid>

      <Dialog open={addAt !== null} onClose={() => setAddAt(null)} maxWidth="sm" fullWidth aria-labelledby="add-section-title">
        <DialogTitle id="add-section-title" sx={{ pr: 7 }}>
          Add a section
          <IconButton aria-label="Close" onClick={() => setAddAt(null)} sx={{ position: 'absolute', right: 12, top: 12 }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{ px: { xs: 1, sm: 2 }, pb: 2 }}>
          <List disablePadding>
            {ADDABLE_TYPES.map((type) => {
              const { label, description, Icon } = SECTION_META[type];
              return (
                <ListItemButton key={type} onClick={() => addSection(type)} sx={{ borderRadius: 2, alignItems: 'flex-start', py: 1.25 }}>
                  <ListItemIcon sx={{ minWidth: 52, mt: 0.25 }}>
                    <Box sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: brand.redTint, color: 'primary.main' }}>
                      <Icon />
                    </Box>
                  </ListItemIcon>
                  <ListItemText primary={label} secondary={description} slotProps={{ primary: { sx: { fontWeight: 700 } } }} />
                </ListItemButton>
              );
            })}
          </List>
        </DialogContent>
      </Dialog>

      <AiPageEditDialog open={aiSection !== null} sectionId={aiSection} onClose={() => setAiSection(null)} getPage={getAiPage} onApply={applyAi} />

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete section?"
        message={
          <>
            The <strong>{deleting ? (deleting.type === 'html' ? deleting.label || 'imported' : SECTION_META[deleting.type].label) : ''}</strong> section
            {deleting && sectionSummary(deleting) ? <> “{sectionSummary(deleting)}”</> : null} will be removed from this page when you save.
          </>
        }
        confirmLabel="Delete section"
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete !== null) remove(toDelete);
          setToDelete(null);
        }}
      />

      <ConfirmDialog
        open={askLive}
        title="Save before switching?"
        message="The live editor opens the saved version of this page. Save your changes (keeping the page's current status) and open the live editor?"
        confirmLabel="Save and open"
        danger={false}
        onClose={() => setAskLive(false)}
        onConfirm={async () => {
          await submit(page?.status ?? 'draft', (saved) => {
            bypassBlock.current = true;
            navigate(`/pages/${saved.id}/live`);
          });
          setAskLive(false);
        }}
      />

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard unsaved changes?"
        message="You have changes to this page that have not been saved. Leave anyway?"
        confirmLabel="Leave without saving"
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </Box>
  );
}

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;
