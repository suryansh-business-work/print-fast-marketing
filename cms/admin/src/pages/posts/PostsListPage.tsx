import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  IconButton,
  InputAdornment,
  LinearProgress,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import PageHeader from '../../components/PageHeader';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { Paginated, Post, PostsMeta } from '../../types';
import { useFeatures } from '../../features/FeaturesContext';
import { formatDate, formatDateTime, postState, timeAgo } from '../../utils/format';
import { useDebounced } from '../../utils/useDebounced';
import ImportDialog from './ImportDialog';

export default function PostsListPage() {
  const stateOn = useFeatures().on('blog.schedule.status');
  const navigate = useNavigate();
  const notify = useNotify();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Post> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<Post | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const q = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<Paginated<Post>>('/posts', { search: q, status, category, page: page + 1, limit });
      setData(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [q, status, category, page, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMeta = useCallback(() => {
    api
      .get<PostsMeta>('/posts/meta')
      .then((m) => setCategories(m.categories))
      .catch(() => {});
  }, []);
  useEffect(loadMeta, [loadMeta]);

  useEffect(() => setPage(0), [q, status, category]);

  const items = data?.items ?? [];
  const allOnPage = items.length > 0 && items.every((p) => selected.has(p.id));
  const someOnPage = items.some((p) => selected.has(p.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const togglePage = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPage) items.forEach((p) => next.delete(p.id));
      else items.forEach((p) => next.add(p.id));
      return next;
    });

  const duplicate = async (post: Post) => {
    try {
      const { post: copy } = await api.post<{ post: Post }>(`/posts/${post.id}/duplicate`);
      notify('Draft copy created');
      navigate(`/posts/${copy.id}`);
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      await api.del(`/posts/${toDelete.id}`);
      notify('Post deleted');
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(toDelete.id);
        return next;
      });
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const exportPosts = async () => {
    setExporting(true);
    try {
      const ids = [...selected];
      await api.download('/posts/export', { ids: ids.length ? ids.join(',') : undefined }, 'posts-export.zip');
      notify(ids.length ? `Exported ${ids.length} post${ids.length > 1 ? 's' : ''}` : 'Exported all posts');
    } catch (err) {
      notify(errorMessage(err, 'Export failed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Blog posts"
        subtitle="Write, publish and manage articles on print-fast.com/blog."
        actions={
          <>
            <Button variant="outlined" color="secondary" startIcon={<FileUploadOutlinedIcon />} onClick={() => setImportOpen(true)}>
              Import
            </Button>
            <Button variant="outlined" color="secondary" startIcon={<FileDownloadOutlinedIcon />} onClick={exportPosts} disabled={exporting}>
              {selected.size ? `Export selected (${selected.size})` : 'Export all'}
            </Button>
            <Button component={RouterLink} to="/posts/new" variant="contained" startIcon={<AddIcon />}>
              New post
            </Button>
          </>
        }
      />

      <Card>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField
            size="small"
            placeholder="Search title, slug or excerpt"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ flex: 1 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
          <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 160 }}>
            <MenuItem value="">All statuses</MenuItem>
            <MenuItem value="published">Published</MenuItem>
            {stateOn && <MenuItem value="scheduled">Scheduled</MenuItem>}
            <MenuItem value="draft">Draft</MenuItem>
          </TextField>
          <TextField select size="small" label="Category" value={category} onChange={(e) => setCategory(e.target.value)} sx={{ minWidth: 200 }}>
            <MenuItem value="">All categories</MenuItem>
            {categories.map((c) => (
              <MenuItem key={c} value={c}>
                {c}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        {selected.size > 0 && (
          <Box sx={{ px: 2, pb: 1.5, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {selected.size} selected
            </Typography>
            <Button size="small" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </Box>
        )}
        {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
        {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
        <TableContainer tabIndex={0} role="region" aria-label="Blog posts">
          <Table sx={{ minWidth: 900 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox checked={allOnPage} indeterminate={someOnPage && !allOnPage} onChange={togglePage} slotProps={{ input: { 'aria-label': 'Select all posts on this page' } }} />
                </TableCell>
                <TableCell sx={{ width: 76, display: { xs: 'none', sm: 'table-cell' } }}>Cover</TableCell>
                <TableCell>Title</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Categories</TableCell>
                <TableCell>Published</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                    No posts match these filters.
                  </TableCell>
                </TableRow>
              )}
              {items.map((p) => (
                <TableRow key={p.id} hover selected={selected.has(p.id)}>
                  <TableCell padding="checkbox">
                    <Checkbox checked={selected.has(p.id)} onChange={() => toggle(p.id)} slotProps={{ input: { 'aria-label': `Select ${p.title}` } }} />
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                    <Avatar variant="rounded" src={p.coverImage ?? undefined} alt={p.coverImageAlt} sx={{ width: 56, height: 40, borderRadius: 1.5, bgcolor: 'grey.100', color: 'grey.500' }}>
                      <ImageOutlinedIcon fontSize="small" />
                    </Avatar>
                  </TableCell>
                  <TableCell sx={{ maxWidth: 360 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      {p.featured && (
                        <Tooltip title="Featured">
                          <StarRoundedIcon sx={{ color: '#f59e0b', fontSize: 18 }} />
                        </Tooltip>
                      )}
                      <Typography component={RouterLink} to={`/posts/${p.id}`} sx={{ fontWeight: 600, color: 'text.primary', textDecoration: 'none', '&:hover': { color: 'primary.main' } }} noWrap>
                        {p.title || '(untitled)'}
                      </Typography>
                    </Box>
                    <Typography variant="body2" color="text.secondary" noWrap>
                      /blog/{p.slug}/
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <StatusChip status={postState(p)} />
                  </TableCell>
                  <TableCell sx={{ maxWidth: 220 }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {p.categories.slice(0, 3).map((c) => (
                        <Chip key={c} label={c} size="small" variant="outlined" />
                      ))}
                      {p.categories.length > 3 && <Chip size="small" label={`+${p.categories.length - 3}`} />}
                    </Box>
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{p.status === 'published' ? (postState(p) === 'scheduled' ? `Goes live ${formatDateTime(p.publishedAt)}` : formatDate(p.publishedAt)) : '—'}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{timeAgo(p.updatedAt)}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <Tooltip title="Edit">
                      <IconButton component={RouterLink} to={`/posts/${p.id}`} size="small">
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={postState(p) === 'published' ? 'View live' : postState(p) === 'scheduled' ? 'Not live yet: scheduled' : 'Only published posts are live'} describeChild>
                      <span>
                        <IconButton
                          href={`/blog/${p.slug}/`}
                          target="_blank"
                          rel="noopener"
                          size="small"
                          disabled={postState(p) !== 'published'}
                          aria-label={`View ${p.title} on the blog (opens in a new tab)`}
                        >
                          <OpenInNewIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Duplicate">
                      <IconButton size="small" onClick={() => duplicate(p)}>
                        <ContentCopyOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete">
                      <IconButton size="small" onClick={() => setToDelete(p)} sx={{ '&:hover': { color: 'primary.main' } }}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={data?.total ?? 0}
          page={page}
          rowsPerPage={limit}
          rowsPerPageOptions={[10, 20, 50, 100]}
          onPageChange={(_, p) => setPage(p)}
          onRowsPerPageChange={(e) => {
            setLimit(Number(e.target.value));
            setPage(0);
          }}
        />
      </Card>

      <ConfirmDialog
        open={!!toDelete}
        title="Delete post?"
        message={
          <>
            <strong>{toDelete?.title}</strong> will be permanently deleted{toDelete?.status === 'published' ? ' and removed from the blog' : ''}. This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void load();
          loadMeta();
        }}
      />
    </>
  );
}
