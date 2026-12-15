import { useCallback, useEffect, useRef, useState } from 'react';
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
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import FormTextField from '../../components/FormTextField';
import RichEditor from '../../components/RichEditor';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { uploadMedia } from '../../api/media';
import { useAuth } from '../../auth/AuthContext';
import type { Post, PostStatus, PostsMeta } from '../../types';
import { formatDateTime, slugify, timeAgo } from '../../utils/format';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { brand } from '../../theme';
import { emptyPost, formToInput, LIMITS, POST_FIELDS, postSchema, postToForm, type PostForm } from './postForm';

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Typography variant="h6" sx={{ mb: 2 }}>
          {title}
        </Typography>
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

  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [meta, setMeta] = useState<PostsMeta>({ categories: [], tags: [], authors: [] });
  const [slugEdited, setSlugEdited] = useState(!isNew);
  // Changing the key remounts the editor with fresh initial content (only on navigation/load).
  const [editorKey, setEditorKey] = useState('new');
  const [coverUploading, setCoverUploading] = useState(false);
  const [saving, setSaving] = useState<PostStatus | null>(null);
  const bypassBlock = useRef(false);
  const skipLoadFor = useRef<string | null>(null);

  const { control, handleSubmit, reset, setValue, setError, getValues, formState } = useForm<PostForm>({
    ...FORM_MODES,
    resolver: yupResolver(postSchema),
    defaultValues: emptyPost(user?.name ?? ''),
  });
  const { isDirty } = formState;

  const title = useWatch({ control, name: 'title' });
  const slug = useWatch({ control, name: 'slug' });
  const coverImage = useWatch({ control, name: 'coverImage' });
  const excerpt = useWatch({ control, name: 'excerpt' });
  const seoTitle = useWatch({ control, name: 'seoTitle' });
  const seoDescription = useWatch({ control, name: 'seoDescription' });

  // Load the post when editing.
  useEffect(() => {
    bypassBlock.current = false;
    if (isNew) {
      setPost(null);
      setSlugEdited(false);
      reset(emptyPost(user?.name ?? ''));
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
        try {
          const res = isNew
            ? await api.post<{ post: Post }>('/posts', payload)
            : await api.put<{ post: Post }>(`/posts/${id}`, payload);
          const saved = res.post;
          setPost(saved);
          reset(postToForm(saved));
          setSlugEdited(true);
          const verb = target === 'published' ? (post?.status === 'published' ? 'Post updated' : 'Post published') : 'Draft saved';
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

  const onCoverPick = async (file: File | undefined) => {
    if (!file) return;
    setCoverUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setValue('coverImage', uploaded.url, { shouldDirty: true, shouldValidate: true });
      if (!getValues('coverImageAlt')) {
        setValue('coverImageAlt', getValues('title') || uploaded.originalName.replace(/\.[^.]+$/, ''), { shouldDirty: true });
      }
    } catch (err) {
      notify(errorMessage(err, 'Cover upload failed'), 'error');
    } finally {
      setCoverUploading(false);
    }
  };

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
  const busy = saving !== null;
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
              {post && <StatusChip status={post.status} />}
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
          {isPublished && (
            <Button href={`/blog/${post.slug}/`} target="_blank" rel="noopener" color="secondary" endIcon={<OpenInNewIcon />}>
              View live
            </Button>
          )}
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
                <FormTextField
                  control={control}
                  name="publishedAt"
                  label="Publish date"
                  type="datetime-local"
                  helperText={post?.publishedAt ? `Currently ${formatDateTime(post.publishedAt)}` : 'Leave blank to use the moment it is first published'}
                  slotProps={{ inputLabel: { shrink: true } }}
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
              <Stack spacing={2}>
                {coverImage ? (
                  <Box sx={{ position: 'relative', borderRadius: 3, overflow: 'hidden', border: `1px solid ${brand.ink100}` }}>
                    <Box component="img" src={coverImage} alt="" sx={{ display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', bgcolor: brand.ink50 }} />
                    {coverUploading && (
                      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,0.7)' }}>
                        <CircularProgress />
                      </Box>
                    )}
                  </Box>
                ) : (
                  <Box
                    component="label"
                    sx={{
                      display: 'grid',
                      placeItems: 'center',
                      aspectRatio: '16 / 9',
                      borderRadius: 3,
                      border: `2px dashed ${brand.ink200}`,
                      bgcolor: brand.ink50,
                      cursor: 'pointer',
                      color: 'text.secondary',
                      textAlign: 'center',
                      '&:hover': { borderColor: brand.red, color: brand.red },
                    }}
                  >
                    {coverUploading ? (
                      <CircularProgress />
                    ) : (
                      <Box>
                        <AddPhotoAlternateOutlinedIcon sx={{ fontSize: 36 }} />
                        <Typography sx={{ fontWeight: 600 }}>Upload cover image</Typography>
                        <Typography variant="body2">JPG, PNG, WebP, GIF or AVIF · max 10 MB</Typography>
                      </Box>
                    )}
                    <input hidden type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={(e) => { void onCoverPick(e.target.files?.[0]); e.target.value = ''; }} />
                  </Box>
                )}
                {coverImage && (
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <Button component="label" size="small" startIcon={<SwapHorizIcon />} disabled={coverUploading}>
                      Replace
                      <input hidden type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={(e) => { void onCoverPick(e.target.files?.[0]); e.target.value = ''; }} />
                    </Button>
                    <Button
                      size="small"
                      color="inherit"
                      startIcon={<DeleteOutlineIcon />}
                      onClick={() => {
                        setValue('coverImage', null, { shouldDirty: true, shouldValidate: true });
                        setValue('coverImageAlt', '', { shouldDirty: true, shouldValidate: true });
                      }}
                    >
                      Remove
                    </Button>
                  </Box>
                )}
                <FormTextField control={control} name="coverImageAlt" label="Alt text" disabled={!coverImage} placeholder="What the image shows" />
              </Stack>
            </SectionCard>

            <SectionCard title="Organise">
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
                  name="authorName"
                  render={({ field, fieldState }) => (
                    <Autocomplete
                      freeSolo
                      options={meta.authors}
                      value={field.value}
                      onChange={(_, value) => field.onChange(value ?? '')}
                      inputValue={field.value}
                      onInputChange={(_, value) => field.onChange(value)}
                      renderInput={(params) => (
                        <TextField {...params} inputRef={field.ref} onBlur={field.onBlur} label="Author name" error={!!fieldState.error} helperText={fieldState.error?.message} />
                      )}
                    />
                  )}
                />
              </Stack>
            </SectionCard>

            <SectionCard title="SEO">
              <Stack spacing={2}>
                <FormTextField control={control} name="seoTitle" label="SEO title" counter={LIMITS.seoTitle} placeholder={title || 'Defaults to the post title'} />
                <FormTextField
                  control={control}
                  name="seoDescription"
                  label="SEO description"
                  multiline
                  minRows={3}
                  counter={LIMITS.seoDescription}
                  placeholder={excerpt || 'Defaults to the excerpt'}
                />
                <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: brand.ink50, border: `1px solid ${brand.ink100}` }}>
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    Search preview
                  </Typography>
                  <Typography sx={{ fontSize: 13, color: '#1a7f37', mt: 0.5 }} noWrap>
                    print-fast.com › blog › {slug || 'slug'}
                  </Typography>
                  <Typography sx={{ fontSize: 18, color: '#1a0dab', lineHeight: 1.3 }} noWrap>
                    {seoTitle || title || 'Post title'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {seoDescription || excerpt || 'The excerpt or SEO description appears here.'}
                  </Typography>
                </Box>
              </Stack>
            </SectionCard>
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
