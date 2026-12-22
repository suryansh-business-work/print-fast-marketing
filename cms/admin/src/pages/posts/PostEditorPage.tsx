import { useCallback, useEffect, useRef, useState } from 'react';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import dayjs from 'dayjs';
import { Link as RouterLink, useBlocker, useNavigate, useParams, type BlockerFunction } from 'react-router-dom';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  Link,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import FormTextField from '../../components/FormTextField';
import RichEditor from '../../components/RichEditor';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useFeatures } from '../../features/FeaturesContext';
import type { Post, PostStatus, PostsMeta } from '../../types';
import { formatDateTime, localInputToIso, postState, slugify, timeAgo } from '../../utils/format';
import { deviceZone, describeZone } from '../../utils/timeZones';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import AuthorPicker from './AuthorPicker';
import CoverImageCard from './CoverImageCard';
import SeoFieldsCard from '../../components/seo/SeoFieldsCard';
import HistoryTools from '../../components/history/HistoryTools';
import AiBlogButton, { type AiBlogDraft } from '../../components/ai/AiBlogButton';
import { emptyPost, formToInput, LIMITS, POST_FIELDS, postSchema, postToForm, type PostForm } from './postForm';

function SectionCard({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1, mb: 2 }}>
          <Typography variant="h6">{title}</Typography>
          {action}
        </Box>
        {children}
      </CardContent>
    </Card>
  );
}

export default function PostEditorPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const notify = useNotify();
  const { user } = useAuth();
  const { on } = useFeatures();
  const schedOn = on('blog.schedule.picker');
  const stateOn = on('blog.schedule.status');

  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [meta, setMeta] = useState<PostsMeta>({ categories: [], tags: [], authors: [] });
  const [slugEdited, setSlugEdited] = useState(!isNew);
  // Changing the key remounts the editor with fresh initial content (only on navigation/load).
  const [editorKey, setEditorKey] = useState('new');
  const [saving, setSaving] = useState<PostStatus | null>(null);
  const bypassBlock = useRef(false);
  const skipLoadFor = useRef<string | null>(null);
  // Set when an AI draft was applied: the next save is recorded as an AI edit in the history.
  const aiEdited = useRef(false);

  const { control, handleSubmit, reset, resetField, setValue, setError, getValues, formState } = useForm<PostForm>({
    ...FORM_MODES,
    resolver: yupResolver(postSchema),
    defaultValues: emptyPost(),
  });
  const { isDirty } = formState;

  const title = useWatch({ control, name: 'title' });
  const slug = useWatch({ control, name: 'slug' });
  const excerpt = useWatch({ control, name: 'excerpt' });
  const coverImage = useWatch({ control, name: 'coverImage' });
  const publishedAtValue = useWatch({ control, name: 'publishedAt' });

  // Load the post when editing.
  useEffect(() => {
    bypassBlock.current = false;
    aiEdited.current = false;
    if (isNew) {
      setPost(null);
      setSlugEdited(false);
      reset(emptyPost());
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
      .get<{ post: Post }>(`/posts/${id}`)
      .then(({ post }) => {
        if (!active) return;
        setPost(post);
        reset(postToForm(post));
        setSlugEdited(true);
        setEditorKey(`${post.id}:${post.updatedAt}`);
      })
      .catch((err) => active && setLoadError(errorMessage(err, 'Could not load this post.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew, reset]);

  useEffect(() => {
    api
      .get<PostsMeta>('/posts/meta')
      .then(setMeta)
      .catch(() => {});
  }, []);

  // Auto-generate the slug from the title until the slug is edited by hand.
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

  const submit = (target: PostStatus) =>
    handleSubmit(
      async (values) => {
        setFormError(null);
        setSaving(target);
        const payload = formToInput({ ...values, status: target });
        const headers = { 'X-PF-Editor': aiEdited.current ? 'ai' : 'post-editor' };
        try {
          const res = isNew
            ? await api.post<{ post: Post }>('/posts', payload, headers)
            : await api.put<{ post: Post }>(`/posts/${id}`, payload, headers);
          aiEdited.current = false;
          const saved = res.post;
          setPost(saved);
          reset(postToForm(saved));
          setSlugEdited(true);
          const verb =
            target === 'published'
              ? postState(saved) === 'scheduled'
                ? `Post scheduled for ${formatDateTime(saved.publishedAt)}`
                : post?.status === 'published'
                  ? 'Post updated'
                  : 'Post published'
              : 'Draft saved';
          notify(verb);
          if (isNew) {
            skipLoadFor.current = saved.id;
            bypassBlock.current = true;
            navigate(`/posts/${saved.id}`, { replace: true });
          }
        } catch (err) {
          if (!applyServerErrors(err, setError, POST_FIELDS)) setFormError(errorMessage(err, 'Could not save the post.'));
          else notify('Please fix the highlighted fields', 'error');
        } finally {
          setSaving(null);
        }
      },
      () => notify('Please fix the highlighted fields', 'error'),
    )();

  if (loading) return <LoadingScreen />;
  if (loadError)
    return (
      <Stack spacing={2} sx={{ maxWidth: 560 }}>
        <Alert severity="error">{loadError}</Alert>
        <Button component={RouterLink} to="/posts" startIcon={<ArrowBackIcon />} sx={{ alignSelf: 'flex-start' }}>
          Back to posts
        </Button>
      </Stack>
    );

  const isPublished = post?.status === 'published';
  const savedState = post ? (stateOn ? postState(post) : post.status) : null;
  const isScheduled = savedState === 'scheduled';
  const isLive = isPublished && !isScheduled;
  // What pressing the main button will do, judged from the date in the form right now.
  const formIso = localInputToIso(publishedAtValue);
  const willSchedule = schedOn && !!formIso && new Date(formIso).getTime() > Date.now();
  const primaryLabel = willSchedule ? (isScheduled ? 'Update schedule' : 'Schedule') : isPublished ? 'Update' : 'Publish';
  const zoneInfo = describeZone(deviceZone());
  const busy = saving !== null;

  const applyAiDraft = (d: AiBlogDraft) => {
    const opts = { shouldDirty: true, shouldValidate: formState.isSubmitted };
    setValue('title', d.title, opts);
    // A published post keeps its address; a new or draft post takes the suggested slug.
    if (!isPublished && d.slug) {
      setSlugEdited(true);
      setValue('slug', d.slug, opts);
    }
    setValue('excerpt', d.excerpt, opts);
    setValue('content', d.content, opts);
    setValue('tags', d.tags, opts);
    setValue('categories', d.categories, opts);
    setValue('seoTitle', d.seoTitle, opts);
    setValue('seoDescription', d.seoDescription, opts);
    setEditorKey(`ai:${Date.now()}`);
    aiEdited.current = true;
    notify('AI draft applied. Review it, then save.');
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
        {isScheduled ? 'Cancel schedule (save as draft)' : isPublished ? 'Unpublish (save as draft)' : 'Save draft'}
      </Button>
      <Button
        variant="contained"
        disabled={busy}
        onClick={() => submit('published')}
        startIcon={saving === 'published' ? <CircularProgress size={16} color="inherit" /> : undefined}
      >
        {primaryLabel}
      </Button>
    </>
  );

  return (
    <Box component="form" noValidate onSubmit={(e) => e.preventDefault()}>
      <Box sx={{ display: 'flex', alignItems: { xs: 'flex-start', md: 'center' }, flexDirection: { xs: 'column', md: 'row' }, gap: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
          <IconButton component={RouterLink} to="/posts" aria-label="Back to posts">
            <ArrowBackIcon />
          </IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="h4" component="h1" noWrap>
                {isNew ? 'New post' : 'Edit post'}
              </Typography>
              {post && savedState && <StatusChip status={savedState} />}
              {isDirty && <Chip size="small" label="Unsaved changes" color="warning" variant="outlined" />}
            </Box>
            {post && (
              <Typography variant="body2" color="text.secondary">
                Last saved {timeAgo(post.updatedAt)} · {post.readingMinutes} min read
              </Typography>
            )}
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {isLive && post && (
            <Button href={`/blog/${post.slug}/`} target="_blank" rel="noopener" color="secondary" endIcon={<OpenInNewIcon />}>
              View live
            </Button>
          )}
          <AiBlogButton
            getExisting={() => ({ title: getValues('title'), content: getValues('content') })}
            hasContent={() => !!getValues('title').trim() || !!getValues('content').replace(/<[^>]*>/g, '').trim()}
            onApply={applyAiDraft}
          />
          <HistoryTools
            entity="post"
            id={post?.id}
            dirty={isDirty}
            refreshKey={post?.updatedAt}
            onReplaced={(doc) => {
              const next = doc as Post;
              setPost(next);
              reset(postToForm(next));
              setEditorKey(`${next.id}:${next.updatedAt}`);
            }}
          />
          {actionButtons}
        </Box>
      </Box>

      {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Stack spacing={2.5}>
            <Card>
              <CardContent sx={{ p: 2.5 }}>
                <Stack spacing={2.5}>
                  <FormTextField
                    control={control}
                    name="title"
                    label="Title"
                    counter={LIMITS.title}
                    slotProps={{ htmlInput: { style: { fontSize: 20, fontWeight: 600 } } }}
                  />
                  <FormTextField
                    control={control}
                    name="slug"
                    label="Slug"
                    onChange={() => setSlugEdited(true)}
                    helperText={`print-fast.com/blog/${slug || '<slug>'}/`}
                    slotProps={{
                      input: {
                        startAdornment: <InputAdornment position="start">/blog/</InputAdornment>,
                        endAdornment: (
                          <InputAdornment position="end">
                            <Tooltip title="Generate from title">
                              <IconButton
                                size="small"
                                edge="end"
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
                  <FormTextField
                    control={control}
                    name="excerpt"
                    label="Excerpt"
                    multiline
                    minRows={2}
                    maxRows={6}
                    counter={LIMITS.excerpt}
                    placeholder="A one or two sentence summary shown on the blog index and in link previews."
                  />
                </Stack>
              </CardContent>
            </Card>

            <Controller
              control={control}
              name="content"
              render={({ field, fieldState }) => (
                <RichEditor
                  key={editorKey}
                  initialContent={getValues('content')}
                  onChange={(html) => setValue('content', html, { shouldDirty: true, shouldValidate: fieldState.isTouched || formState.isSubmitted })}
                  onBlur={field.onBlur}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                />
              )}
            />
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <Stack spacing={2.5} sx={{ position: { lg: 'sticky' }, top: { lg: 88 } }}>
            <SectionCard title="Publishing">
              <Stack spacing={2}>
                {isScheduled && post && (
                  <Alert severity="info" icon={<EventAvailableOutlinedIcon fontSize="inherit" />}>
                    Scheduled: this post goes live on <strong>{formatDateTime(post.publishedAt)}</strong>. Until then visitors can’t see it.
                  </Alert>
                )}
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
                <Controller
                  control={control}
                  name="publishedAt"
                  render={({ field, fieldState }) => (
                    <DateTimePicker
                      label={schedOn ? 'Publish date' : 'Published on'}
                      disabled={!schedOn}
                      value={field.value ? dayjs(field.value) : null}
                      onChange={(d) => field.onChange(d && d.isValid() ? d.format('YYYY-MM-DDTHH:mm') : '')}
                      onClose={field.onBlur}
                      inputRef={field.ref}
                      format="MMM D, YYYY h:mm A"
                      ampm
                      slotProps={{
                        field: { clearable: true },
                        textField: {
                          fullWidth: true,
                          name: field.name,
                          onBlur: field.onBlur,
                          error: !!fieldState.error,
                          helperText:
                            fieldState.error?.message ??
                            (!schedOn
                              ? 'Scheduling is switched off in Settings → Advanced.'
                              : willSchedule
                                ? `Will go live at this time (${zoneInfo.offset}, ${zoneInfo.city}). Press “${primaryLabel}” to schedule it.`
                                : post?.publishedAt
                                  ? `Currently ${formatDateTime(post.publishedAt)}. Pick a future time to schedule.`
                                  : `Leave blank to publish right away, or pick a future time to schedule (${zoneInfo.offset}, ${zoneInfo.city}).`),
                        },
                      }}
                    />
                  )}
                />
                <Controller
                  control={control}
                  name="featured"
                  render={({ field }) => (
                    <FormControlLabel
                      control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                      label={
                        <Box>
                          <Typography sx={{ fontWeight: 600 }}>Featured post</Typography>
                          <Typography variant="body2" color="text.secondary">
                            Highlighted at the top of the blog
                          </Typography>
                        </Box>
                      }
                    />
                  )}
                />
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', '& > *': { flex: 1 } }}>{actionButtons}</Box>
              </Stack>
            </SectionCard>

            <SectionCard title="Cover image">
              <CoverImageCard control={control} setValue={setValue} getValues={getValues} />
            </SectionCard>

            <SectionCard
              title="Organise"
              action={
                <Link component={RouterLink} to="/taxonomies" variant="body2" sx={{ fontWeight: 600 }}>
                  Manage categories &amp; tags
                </Link>
              }
            >
              <Stack spacing={2}>
                {(['categories', 'tags'] as const).map((name) => (
                  <Controller
                    key={name}
                    control={control}
                    name={name}
                    render={({ field, fieldState }) => {
                      const errs = fieldState.error as unknown as { message?: string } | { message?: string }[] | undefined;
                      const message = Array.isArray(errs) ? errs.find(Boolean)?.message : errs?.message;
                      return (
                        <Autocomplete
                          multiple
                          freeSolo
                          autoSelect
                          filterSelectedOptions
                          options={name === 'categories' ? meta.categories : meta.tags}
                          value={field.value}
                          onChange={(_, value) => field.onChange(Array.from(new Set(value.map((v) => v.trim()).filter(Boolean))))}
                          onBlur={field.onBlur}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              inputRef={field.ref}
                              label={name === 'categories' ? 'Categories' : 'Tags'}
                              placeholder={field.value.length ? '' : 'Type and press Enter'}
                              error={!!message}
                              helperText={message}
                            />
                          )}
                        />
                      );
                    }}
                  />
                ))}
                <Controller
                  control={control}
                  name="authors"
                  render={({ field, fieldState }) => {
                    const errs = fieldState.error as unknown as { message?: string } | { message?: string }[] | undefined;
                    const message = Array.isArray(errs) ? errs.find(Boolean)?.message : errs?.message;
                    return (
                      <AuthorPicker
                        value={field.value}
                        onChange={(next) => field.onChange(next)}
                        onBlur={field.onBlur}
                        inputRef={field.ref}
                        error={message}
                        max={LIMITS.authors}
                        defaultName={isNew ? user?.name : undefined}
                        onDefault={(next) => resetField('authors', { defaultValue: next })}
                      />
                    );
                  }}
                />
              </Stack>
            </SectionCard>

            <SeoFieldsCard
              control={control}
              url={{ host: 'print-fast.com', path: `/blog/${slug || 'your-post'}/` }}
              fallback={{ title, description: excerpt, image: coverImage }}
              imageFallbackLabel="the cover image"
            />
          </Stack>
        </Grid>
      </Grid>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard unsaved changes?"
        message="You have changes to this post that have not been saved. Leave anyway?"
        confirmLabel="Leave without saving"
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </Box>
  );
}
