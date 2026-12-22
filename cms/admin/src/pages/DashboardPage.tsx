import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Divider,
  Grid,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import MarkEmailUnreadOutlinedIcon from '@mui/icons-material/MarkEmailUnreadOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import AddIcon from '@mui/icons-material/Add';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PageHeader from '../components/PageHeader';
import LoadingScreen from '../components/LoadingScreen';
import StatusChip from '../components/StatusChip';
import ActivityCalendar from '../components/ActivityCalendar';
import ChartCard from '../components/charts/ChartCard';
import AreaChart from '../components/charts/AreaChart';
import BarList from '../components/charts/BarList';
import Columns from '../components/charts/Columns';
import SegmentedBar from '../components/charts/SegmentedBar';
import { NEUTRAL, SERIES } from '../components/charts/palette';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useFeatures } from '../features/FeaturesContext';
import type { DashboardData, DashboardInsight } from '../types';
import { formatDate, formatNumber, postState, timeAgo } from '../utils/format';
import { formLabel, submissionSummary } from '../utils/submissions';
import { brand } from '../theme';

const RANGES = [7, 30, 90] as const;

function StatCard({ label, value, icon, color, note }: { label: string; value: number; icon: React.ReactNode; color: string; note?: React.ReactNode }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <Avatar variant="rounded" sx={{ bgcolor: alpha(color, 0.12), color, width: 48, height: 48, borderRadius: 3 }}>
          {icon}
        </Avatar>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" sx={{ lineHeight: 1.1 }}>
            {formatNumber(value)}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
            {label}
          </Typography>
          {note && (
            <Typography variant="caption" color="text.secondary" component="div">
              {note}
            </Typography>
          )}
        </Box>
      </CardContent>
    </Card>
  );
}

/** "+25% vs the previous 30 days", with an arrow; no colour judgement (more enquiries is not always good news). */
function Delta({ now, before, days }: { now: number; before: number; days: number }) {
  if (before === 0 && now === 0) return <>Same as the previous {days} days</>;
  if (before === 0) return <>None in the previous {days} days</>;
  const change = Math.round(((now - before) / before) * 100);
  const Icon = change >= 0 ? TrendingUpIcon : TrendingDownIcon;
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      <Icon sx={{ fontSize: 14 }} />
      {change > 0 ? '+' : ''}
      {change}% vs the previous {days} days
    </Box>
  );
}

const TONE: Record<DashboardInsight['tone'], { icon: React.ReactNode; color: string; label: string }> = {
  critical: { icon: <ErrorOutlineIcon fontSize="small" />, color: '#c62828', label: 'Needs action' },
  warning: { icon: <WarningAmberOutlinedIcon fontSize="small" />, color: '#b45309', label: 'Heads up' },
  info: { icon: <InfoOutlinedIcon fontSize="small" />, color: '#1565c0', label: 'Good to know' },
  good: { icon: <CheckCircleOutlineIcon fontSize="small" />, color: '#157a3e', label: 'All good' },
};

function Insights({ items }: { items: DashboardInsight[] }) {
  return (
    <Card>
      <CardHeader title="Insights" subheader="What is worth your attention right now" slotProps={{ title: { variant: 'h6', sx: { fontSize: '1rem' } } }} />
      <Divider />
      <List disablePadding>
        {items.map((i) => {
          const t = TONE[i.tone];
          const content = (
            <>
              <Box sx={{ color: t.color, display: 'flex', mr: 1.5, mt: 0.25 }} role="img" aria-label={t.label}>
                {t.icon}
              </Box>
              <ListItemText
                primary={i.title}
                secondary={
                  <>
                    {i.detail}
                    {i.href && i.hrefLabel && (
                      <Box component="span" sx={{ display: 'block', mt: 0.5, color: 'primary.main', fontWeight: 600 }}>
                        {i.hrefLabel} →
                      </Box>
                    )}
                  </>
                }
                slotProps={{ primary: { sx: { fontWeight: 600 } } }}
              />
            </>
          );
          return i.href ? (
            <ListItemButton key={i.id} component={RouterLink} to={i.href} divider sx={{ alignItems: 'flex-start' }}>
              {content}
            </ListItemButton>
          ) : (
            <Box key={i.id} sx={{ display: 'flex', alignItems: 'flex-start', px: 2, py: 1.25, borderBottom: '1px solid', borderColor: 'divider' }}>
              {content}
            </Box>
          );
        })}
      </List>
    </Card>
  );
}

function shortDay(date: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}
function longDay(date: string) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}
function monthName(month: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`));
}
function monthLong(month: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`));
}
const pctOf = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '0%');

function Legend({ items }: { items: Array<{ name: string; color: string }> }) {
  return (
    <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mt: 1 }}>
      {items.map((i) => (
        <Box key={i.name} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: i.color }} />
          <Typography variant="caption" color="text.secondary">
            {i.name}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export default function DashboardPage() {
  const { user, can } = useAuth();
  const { on } = useFeatures();
  // The range lives in the address (?days=7), so a refresh or a shared link keeps it.
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('days'));
  const days: number = (RANGES as readonly number[]).includes(asked) ? asked : 30;
  const setDays = (d: number) => setParams(d === 30 ? {} : { days: String(d) }, { replace: true });
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get<DashboardData>(`/dashboard?days=${days}`)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setError(null);
        }
      })
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [days]);

  const firstName = user?.name?.split(' ')[0] || 'there';
  const F = data?.features;
  const c = data?.charts;

  const trend = useMemo(() => c?.submissionsByDay?.map((d) => ({ label: shortDay(d.date), title: longDay(d.date), value: d.count })) ?? [], [c]);
  const weekdays = useMemo(() => c?.submissionsByWeekday?.map((w) => ({ label: w.name.slice(0, 3), title: w.name, values: [w.count] })) ?? [], [c]);

  const showPosts = can('blogs');
  const showPages = can('pages');
  const contentSeries = [...(showPosts ? [{ name: 'Posts', color: SERIES[1] }] : []), ...(showPages ? [{ name: 'Pages', color: SERIES[2] }] : [])];
  // Columns draws values[i] against series[i], so keep the arrays aligned when a permission hides one series.
  const contentData = useMemo(
    () =>
      c?.publishedByMonth?.map((m) => ({
        label: monthName(m.month),
        title: monthLong(m.month),
        values: [...(showPosts ? [m.posts] : []), ...(showPages ? [m.pages] : [])],
      })) ?? [],
    [c, showPosts, showPages],
  );

  return (
    <>
      <PageHeader
        title={`Hello, ${firstName}`}
        subtitle="Here is what is happening on print-fast.com."
        actions={
          <>
            {can('blogs') && (
              <Button component={RouterLink} to="/posts/new" variant="contained" startIcon={<AddIcon />}>
                New post
              </Button>
            )}
            {can('pages') && (
              <Button component={RouterLink} to="/pages/new" variant={can('blogs') ? 'outlined' : 'contained'} startIcon={<AddIcon />}>
                New page
              </Button>
            )}
            {data?.blogEnabled !== false && (
              <Button href="/blog/" target="_blank" rel="noopener" variant="outlined" color="secondary" endIcon={<OpenInNewIcon />}>
                View blog
              </Button>
            )}
          </>
        }
      />
      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}
      {!data && !error && <LoadingScreen />}
      {data && F && c && (
        <Box aria-busy={loading} sx={{ position: 'relative' }}>
          {loading && <LinearProgress sx={{ position: 'absolute', top: -8, left: 0, right: 0, borderRadius: 1 }} aria-label="Updating the dashboard" />}
          <Box sx={{ opacity: loading ? 0.55 : 1, transition: 'opacity 150ms', pointerEvents: loading ? 'none' : undefined }}>
          {data.blogEnabled === false && can('blogs') && (
            <Alert severity="warning" sx={{ mb: 3 }} action={<Button component={RouterLink} to="/settings/blog" color="inherit" size="small">Blog settings</Button>}>
              The blog is switched off, so visitors can’t see it. Posts you write are saved but stay hidden.
            </Alert>
          )}

          {(F.trend || F.forms || F.weekday || F.pages || F.inbox || F.content) && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
              <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
                Show the last
              </Typography>
              <ToggleButtonGroup size="small" exclusive value={days} onChange={(_, v: number | null) => v && setDays(v)} aria-label="Date range for the charts">
                {RANGES.map((r) => (
                  <ToggleButton key={r} value={r} sx={{ px: 1.75, textTransform: 'none' }}>
                    {r} days
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
              <Typography variant="caption" color="text.secondary">
                Days follow the {data.range.timeZone} time zone.
              </Typography>
            </Box>
          )}

          {F.stats && (
            <Grid container spacing={2.5} sx={{ mb: 3 }}>
              {can('blogs') && (
                <>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard label="Published posts" value={data.posts.published} icon={<ArticleOutlinedIcon />} color="#1f9d55" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard label="Draft posts" value={data.posts.draft} icon={<EditNoteOutlinedIcon />} color={brand.ink500} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard label={`Posts published, last ${data.range.days} days`} value={data.posts.publishedInRange} icon={<ArticleOutlinedIcon />} color="#1f9d55" />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard label="Scheduled posts" value={data.posts.scheduled} icon={<EventAvailableOutlinedIcon />} color="#1565c0" note={data.posts.scheduled ? 'Go live on their publish date' : undefined} />
                  </Grid>
                </>
              )}
              {can('pages') && data.pages && (
                <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                  <StatCard label={`Pages published, last ${data.range.days} days`} value={data.pages.publishedInRange} icon={<DescriptionOutlinedIcon />} color="#0f766e" />
                </Grid>
              )}
              {can('pages') && data.pages && (
                <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                  <StatCard label="Published pages" value={data.pages.published} icon={<DescriptionOutlinedIcon />} color="#0f766e" note={`${data.pages.draft} ${data.pages.draft === 1 ? 'draft' : 'drafts'}`} />
                </Grid>
              )}
              {can('forms') && (
                <>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard label="Total submissions" value={data.submissions.total} icon={<InboxOutlinedIcon />} color={brand.navy} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard label="Unread submissions" value={data.submissions.unread} icon={<MarkEmailUnreadOutlinedIcon />} color={brand.red} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <StatCard
                      label={`Last ${data.range.days} days`}
                      value={data.submissions.inRange}
                      icon={<TodayOutlinedIcon />}
                      color="#1e88e5"
                      note={<Delta now={data.submissions.inRange} before={data.submissions.previous} days={data.range.days} />}
                    />
                  </Grid>
                </>
              )}
            </Grid>
          )}

          {F.insights && data.insights.length > 0 && (
            <Box sx={{ mb: 3 }}>
              <Insights items={data.insights} />
            </Box>
          )}

          <Grid container spacing={2.5} sx={{ mb: 3 }}>
            {can('forms') && c.submissionsByDay && (
              <Grid size={{ xs: 12, lg: 8 }}>
                <ChartCard
                  title="Form submissions"
                  subtitle={`${formatNumber(data.submissions.inRange)} in the last ${data.range.days} days`}
                  table={{ head: ['Day', 'Submissions'], rows: trend.map((t) => [t.title, t.value]) }}
                  empty={data.submissions.inRange === 0 ? `No submissions in the last ${data.range.days} days.` : undefined}
                >
                  <AreaChart data={trend} color={SERIES[0]} unit="submissions" averageLabel="Daily average" />
                </ChartCard>
              </Grid>
            )}
            {can('forms') && c.submissionStatus && (
              <Grid size={{ xs: 12, lg: 4 }}>
                <ChartCard title="Inbox" subtitle="All submissions by status" empty={data.submissions.total === 0 ? 'Nothing in the inbox yet.' : undefined}>
                  <SegmentedBar
                    label="Submissions by status"
                    parts={[
                      { name: 'Unread', value: c.submissionStatus.new, color: SERIES[0] },
                      { name: 'Read', value: c.submissionStatus.read, color: SERIES[2] },
                      { name: 'Archived', value: c.submissionStatus.archived, color: NEUTRAL },
                    ]}
                  />
                </ChartCard>
              </Grid>
            )}
            {can('forms') && c.submissionsByForm && (
              <Grid size={{ xs: 12, md: 6, lg: 4 }}>
                <ChartCard
                  title="Which forms get used"
                  subtitle={`Last ${data.range.days} days`}
                  table={{ head: ['Form', 'Submissions'], rows: c.submissionsByForm.map((f) => [formLabel(f.form), f.count]) }}
                  empty={c.submissionsByForm.length === 0 ? 'No submissions in this range.' : undefined}
                >
                  <BarList
                    rows={c.submissionsByForm.map((f) => ({
                      label: formLabel(f.form),
                      value: f.count,
                      hint: `${pctOf(f.count, data.submissions.inRange)} of submissions`,
                      color: SERIES[0],
                    }))}
                  />
                </ChartCard>
              </Grid>
            )}
            {can('forms') && c.submissionsByWeekday && (
              <Grid size={{ xs: 12, md: 6, lg: 4 }}>
                <ChartCard
                  title="Busiest weekdays"
                  subtitle={`Last ${data.range.days} days`}
                  table={{ head: ['Weekday', 'Submissions'], rows: weekdays.map((w) => [w.title, w.values[0]]) }}
                  empty={data.submissions.inRange === 0 ? 'No submissions in this range.' : undefined}
                >
                  <Columns data={weekdays} series={[{ name: 'Submissions', color: SERIES[0] }]} unit="submissions" highlightMax />
                </ChartCard>
              </Grid>
            )}
            {can('forms') && c.topPages && (
              <Grid size={{ xs: 12, lg: 4 }}>
                <ChartCard
                  title="Pages that bring enquiries"
                  subtitle="Where visitors were when they submitted"
                  table={{ head: ['Page', 'Submissions'], rows: c.topPages.map((p) => [p.path, p.count]) }}
                  empty={c.topPages.length === 0 ? 'No page data in this range.' : undefined}
                >
                  <BarList rows={c.topPages.map((p) => ({ label: p.path, value: p.count, hint: `${pctOf(p.count, data.submissions.inRange)} of submissions`, color: SERIES[0] }))} />
                </ChartCard>
              </Grid>
            )}
            {c.publishedByMonth && contentSeries.length > 0 && (
              <Grid size={{ xs: 12, lg: 8 }}>
                <ChartCard
                  title="What you published"
                  subtitle="Per month, last 6 months"
                  table={{ head: ['Month', ...contentSeries.map((s) => s.name)], rows: contentData.map((m) => [m.title, ...m.values]) }}
                  empty={contentData.every((m) => m.values.every((v) => v === 0)) ? 'Nothing published in the last 6 months.' : undefined}
                >
                  <Columns data={contentData} series={contentSeries} unit="published" />
                  {contentSeries.length > 1 && <Legend items={contentSeries} />}
                </ChartCard>
              </Grid>
            )}
            {can('pages') && data.pages && F.content && (
              <Grid size={{ xs: 12, lg: c.publishedByMonth && contentSeries.length > 0 ? 4 : 12 }}>
                <ChartCard title="Pages by site" subtitle="Published and draft" empty={data.pages.published + data.pages.draft === 0 ? 'No pages yet.' : undefined}>
                  <Box sx={{ display: 'grid', gap: 2.5 }}>
                    {(['main', 'shop'] as const).map((site) => (
                      <Box key={site}>
                        <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>
                          {site === 'main' ? 'Main site (print-fast.com)' : 'Shop (shop.print-fast.com)'}
                        </Typography>
                        <SegmentedBar
                          label={site === 'main' ? 'Main site pages by status' : 'Shop pages by status'}
                          parts={[
                            { name: 'Published', value: data.pages!.bySite[site].published, color: SERIES[2] },
                            { name: 'Draft', value: data.pages!.bySite[site].draft, color: NEUTRAL },
                          ]}
                        />
                      </Box>
                    ))}
                  </Box>
                </ChartCard>
              </Grid>
            )}
          </Grid>

          {F.recent && (
            <Grid container spacing={2.5} sx={{ mb: 3 }}>
              {can('forms') && (
                <Grid size={{ xs: 12, lg: 6 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardHeader
                      title="Recent submissions"
                      slotProps={{ title: { variant: 'h6' } }}
                      action={
                        <Button component={RouterLink} to="/submissions" size="small">
                          View all
                        </Button>
                      }
                    />
                    <Divider />
                    {data.recentSubmissions.length === 0 ? (
                      <Typography color="text.secondary" sx={{ p: 3 }}>
                        No submissions yet.
                      </Typography>
                    ) : (
                      <List disablePadding component="div">
                        {data.recentSubmissions.map((s) => {
                          const sum = submissionSummary(s);
                          return (
                            <ListItemButton key={s.id} component={RouterLink} to={`/submissions?open=${s.id}`} divider>
                              <ListItemText
                                primary={
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                    <Typography sx={{ fontWeight: s.status === 'new' ? 700 : 500 }} noWrap>
                                      {sum.primary}
                                    </Typography>
                                    {s.status === 'new' && <StatusChip status="new" />}
                                  </Box>
                                }
                                secondary={`${formLabel(s.form)} · ${timeAgo(s.createdAt)}${sum.secondary ? ` · ${sum.secondary}` : ''}`}
                                slotProps={{ secondary: { noWrap: true } }}
                              />
                            </ListItemButton>
                          );
                        })}
                      </List>
                    )}
                  </Card>
                </Grid>
              )}
              {can('blogs') && (
                <Grid size={{ xs: 12, lg: 6 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardHeader
                      title="Recent posts"
                      slotProps={{ title: { variant: 'h6' } }}
                      action={
                        <Button component={RouterLink} to="/posts" size="small">
                          View all
                        </Button>
                      }
                    />
                    <Divider />
                    {data.recentPosts.length === 0 ? (
                      <Box sx={{ p: 3 }}>
                        <Typography color="text.secondary" sx={{ mb: 2 }}>
                          No posts yet.
                        </Typography>
                        <Button component={RouterLink} to="/posts/new" variant="contained" startIcon={<AddIcon />}>
                          Write the first post
                        </Button>
                      </Box>
                    ) : (
                      <List disablePadding component="div">
                        {data.recentPosts.map((p) => {
                          const state = postState(p);
                          const when = state === 'published' ? `Published ${formatDate(p.publishedAt)}` : state === 'scheduled' ? `Goes live ${formatDate(p.publishedAt)}` : 'Draft';
                          return (
                            <ListItemButton key={p.id} component={RouterLink} to={`/posts/${p.id}`} divider>
                              <ListItemText
                                primary={p.title}
                                secondary={`${when} · updated ${timeAgo(p.updatedAt)}`}
                                slotProps={{ primary: { noWrap: true, sx: { fontWeight: 600 } } }}
                              />
                              <StatusChip status={state} />
                            </ListItemButton>
                          );
                        })}
                      </List>
                    )}
                  </Card>
                </Grid>
              )}
            </Grid>
          )}

          {on('dashboard.calendar') && <ActivityCalendar timeZone={data.range.timeZone} />}

          {!can('blogs') && !can('pages') && !can('forms') && (
            <Alert severity="info">Your account has no content permissions yet. Ask the owner to grant access.</Alert>
          )}
          </Box>
        </Box>
      )}
    </>
  );
}
