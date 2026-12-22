import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { Alert, AlertTitle, Box, Button, CircularProgress, Grid, Stack } from '@mui/material';
import FormTextField from '../../components/FormTextField';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { useFeatures } from '../../features/FeaturesContext';
import { FORM_MODES } from '../../utils/forms';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors } from './seo/seoSettingsForm';

// Server: cms/server/src/lib/preferences.ts (blog.*, feed.*), routes/preferences.ts (GET/PUT /preferences/blog).
const int = (min: number, max: number, msg?: string) =>
  yup.number().typeError('Enter a number').integer('Whole numbers only').min(min, msg ?? `At least ${min}`).max(max, `At most ${max}`).required('Required');

const schema = yup.object({
  blog: yup.object({
    enabled: yup.boolean().defined(),
    postsPerPage: int(3, 48),
    relatedPosts: int(0, 3),
    showReadingTime: yup.boolean().defined(),
  }),
  feed: yup.object({ enabled: yup.boolean().defined(), items: int(5, 100) }),
});
type Values = yup.InferType<typeof schema>;

export default function BlogTab() {
  const notify = useNotify();
  const { on: flag } = useFeatures();
  const switchSection = flag('blog.settings.switch');
  const readingSection = flag('blog.settings.reading');
  const rssSection = flag('blog.settings.rss');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
  });

  useEffect(() => {
    api
      .get<Values>('/preferences/blog')
      .then((r) => reset({ blog: r.blog, feed: r.feed }))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoaded(true));
  }, [reset]);

  const on = useWatch({ control, name: 'blog.enabled' });
  const feedOn = useWatch({ control, name: 'feed.enabled' });

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      const r = await api.put<Values>('/preferences/blog', v);
      reset({ blog: r.blog, feed: r.feed });
      notify(r.blog.enabled ? 'Blog settings saved' : 'Blog switched off');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  };

  if (!loaded) return <LoadingScreen />;
  if (error && !formState.defaultValues?.blog) return <Alert severity="error">{error}</Alert>;

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)} sx={{ maxWidth: 860 }}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}

        {switchSection && (
        <SettingsSection
          id="blog-switch"
          title="Blog on the website"
          description="Turn the whole blog at print-fast.com/blog on or off. Your posts, categories and authors stay saved either way, and you can keep writing in the admin."
        >
          <Stack spacing={2}>
            <SwitchRow
              control={control}
              name="blog.enabled"
              title="Show the blog on the website"
              description="On: the blog is live and its link shows in the website menus. Off: /blog, the RSS feed and the blog sitemap answer “page not found”, and the Blog link is removed from the menus."
            />
            {!on && (
              <Alert severity="error">
                <AlertTitle>The blog is switched off</AlertTitle>
                Visitors can’t open the blog and the Blog link is hidden in the header and footer menus. In{' '}
                <Button component={RouterLink} to="/navigation" size="small" sx={{ verticalAlign: 'baseline', p: 0, minWidth: 0 }}>
                  Navigation
                </Button>{' '}
                that link shows in red. Save with the switch on to bring the blog back.
              </Alert>
            )}
          </Stack>
        </SettingsSection>
        )}

        {readingSection && (
        <SettingsSection id="blog-reading" title="Blog reading" description="How the blog lists and shows posts.">
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="blog.postsPerPage" label="Posts per page" type="number" numeric disabled={!on} helperText="Blog home, categories, tags, search (3–48)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={control} name="blog.relatedPosts" label="Related posts under a post" type="number" numeric disabled={!on} helperText="0 hides the section (up to 3)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <SwitchRow control={control} name="blog.showReadingTime" title="Show reading time" description="“5 min read” on cards and posts." />
            </Grid>
          </Grid>
        </SettingsSection>
        )}

        {rssSection && (
        <SettingsSection id="blog-feed" title="RSS feed" description="A feed readers and aggregators can follow, at print-fast.com/blog/rss.xml.">
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6 }}>
              <SwitchRow control={control} name="feed.enabled" title="Publish the RSS feed" description="Only available while the blog is on." />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <FormTextField control={control} name="feed.items" label="Posts in the feed" type="number" numeric disabled={!on || !feedOn} helperText="Newest first (5–100)" />
            </Grid>
          </Grid>
        </SettingsSection>
        )}

        {!switchSection && !readingSection && !rssSection && <Alert severity="info">Every blog setting is switched off in Settings → Advanced.</Alert>}

        <Box>
          <Button
            type="submit"
            variant="contained"
            disabled={formState.isSubmitting || !formState.isDirty}
            startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Save changes
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}
