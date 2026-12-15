import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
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
  List,
  ListItemButton,
  ListItemText,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import MarkEmailUnreadOutlinedIcon from '@mui/icons-material/MarkEmailUnreadOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import AddIcon from '@mui/icons-material/Add';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PageHeader from '../components/PageHeader';
import LoadingScreen from '../components/LoadingScreen';
import StatusChip from '../components/StatusChip';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { DashboardData } from '../types';
import { formatDate, formatNumber, timeAgo } from '../utils/format';
import { formLabel, submissionSummary } from '../utils/submissions';
import { brand } from '../theme';

function StatCard({ label, value, icon, color }: { label: string; value: number; icon: React.ReactNode; color: string }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <Avatar variant="rounded" sx={{ bgcolor: alpha(color, 0.12), color, width: 48, height: 48, borderRadius: 3 }}>
          {icon}
        </Avatar>
        <Box>
          <Typography variant="h4" sx={{ lineHeight: 1.1 }}>
            {formatNumber(value)}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
            {label}
          </Typography>
        </Box>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { user, can } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<DashboardData>('/dashboard')
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const firstName = user?.name?.split(' ')[0] || 'there';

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
            <Button href="/blog/" target="_blank" rel="noopener" variant="outlined" color="secondary" endIcon={<OpenInNewIcon />}>
              View blog
            </Button>
          </>
        }
      />
      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}
      {!data && !error && <LoadingScreen />}
      {data && (
        <>
          <Grid container spacing={2.5} sx={{ mb: 3 }}>
            {can('blogs') && (
              <>
                <Grid size={{ xs: 12, sm: 6, lg: 'grow' }}>
                  <StatCard label="Published posts" value={data.posts.published} icon={<ArticleOutlinedIcon />} color="#1f9d55" />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, lg: 'grow' }}>
                  <StatCard label="Draft posts" value={data.posts.draft} icon={<EditNoteOutlinedIcon />} color={brand.ink500} />
                </Grid>
              </>
            )}
            {can('forms') && (
              <>
                <Grid size={{ xs: 12, sm: 6, lg: 'grow' }}>
                  <StatCard label="Total submissions" value={data.submissions.total} icon={<InboxOutlinedIcon />} color={brand.navy} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, lg: 'grow' }}>
                  <StatCard label="Unread submissions" value={data.submissions.unread} icon={<MarkEmailUnreadOutlinedIcon />} color={brand.red} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, lg: 'grow' }}>
                  <StatCard label="Last 7 days" value={data.submissions.last7Days} icon={<TodayOutlinedIcon />} color="#1e88e5" />
                </Grid>
              </>
            )}
          </Grid>

          <Grid container spacing={2.5}>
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
                      {data.recentPosts.map((p) => (
                        <ListItemButton key={p.id} component={RouterLink} to={`/posts/${p.id}`} divider>
                          <ListItemText
                            primary={p.title}
                            secondary={`${p.status === 'published' ? `Published ${formatDate(p.publishedAt)}` : 'Draft'} · updated ${timeAgo(p.updatedAt)}`}
                            slotProps={{ primary: { noWrap: true, sx: { fontWeight: 600 } } }}
                          />
                          <StatusChip status={p.status} />
                        </ListItemButton>
                      ))}
                    </List>
                  )}
                </Card>
              </Grid>
            )}
          </Grid>
          {!can('blogs') && !can('pages') && !can('forms') && (
            <Alert severity="info">Your account has no content permissions yet. Ask the owner to grant access.</Alert>
          )}
        </>
      )}
    </>
  );
}
