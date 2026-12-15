import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  IconButton,
  InputAdornment,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlineOutlined';
import PageHeader from '../../components/PageHeader';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { Author } from '../../types';
import { brand } from '../../theme';
import AuthorDialog from './AuthorDialog';
import { initialsOf } from './authorForm';

const posts = (n: number) => `${n} post${n === 1 ? '' : 's'}`;

export default function AuthorsPage() {
  const notify = useNotify();
  const [items, setItems] = useState<Author[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{ author: Author | null } | null>(null);
  const [toDelete, setToDelete] = useState<Author | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems((await api.get<{ items: Author[] }>('/authors')).items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((a) => [a.name, a.role, a.slug, a.email].some((v) => v?.toLowerCase().includes(needle)));
  }, [items, search]);

  const remove = async () => {
    if (!toDelete) return;
    try {
      const res = await api.del<{ ok: boolean; updatedPosts: number }>(`/authors/${toDelete.id}`);
      notify(res?.updatedPosts ? `Author deleted and removed from ${posts(res.updatedPosts)}` : 'Author deleted');
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Authors"
        subtitle="The people shown as writers on blog posts. A post can have up to five authors."
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ author: null })}>
            New author
          </Button>
        }
      />
      <Card>
        <Stack direction="row" sx={{ p: 2 }}>
          <TextField
            size="small"
            placeholder="Search authors"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ flex: 1, maxWidth: { sm: 420 } }}
            slotProps={{
              input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
              htmlInput: { 'aria-label': 'Search authors' },
            }}
          />
        </Stack>
        {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
        {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
        {!loading && !error && items.length === 0 ? (
          <Box sx={{ textAlign: 'center', py: 6, px: 2 }}>
            <PeopleOutlineIcon sx={{ fontSize: 44, color: 'text.secondary' }} />
            <Typography variant="h6" component="p" sx={{ mt: 1 }}>
              No authors yet
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
              Add the people who write for the blog.
            </Typography>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ author: null })}>
              New author
            </Button>
          </Box>
        ) : (
          <TableContainer tabIndex={0} role="region" aria-label="Authors">
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Author</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Role</TableCell>
                  <TableCell>Posts</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!loading && shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                      No authors match “{search}”.
                    </TableCell>
                  </TableRow>
                )}
                {shown.map((a) => (
                  <TableRow key={a.id} hover>
                    <TableCell sx={{ maxWidth: { xs: 190, sm: 360 } }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
                        <Avatar src={a.avatar || undefined} alt="" sx={{ width: 40, height: 40, bgcolor: brand.navy, fontSize: 15, fontWeight: 700 }}>
                          {initialsOf(a.name)}
                        </Avatar>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 600 }} noWrap>
                            {a.name}
                          </Typography>
                          <Typography variant="body2" color="text.secondary" noWrap>
                            <Box component="span" sx={{ display: { md: 'none' } }}>
                              {a.role ? `${a.role} · ` : ''}
                            </Box>
                            /{a.slug}
                          </Typography>
                        </Box>
                      </Box>
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, color: a.role ? undefined : 'text.secondary' }}>{a.role || '—'}</TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ whiteSpace: { sm: 'nowrap' } }}>
                        {posts(a.postCount ?? 0)}
                        <Box component="span" sx={{ color: 'text.secondary' }}>
                          {' '}
                          · {a.publishedCount ?? 0} published
                        </Box>
                      </Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Tooltip title="Edit">
                        <IconButton size="small" aria-label={`Edit ${a.name}`} onClick={() => setDialog({ author: a })}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton size="small" aria-label={`Delete ${a.name}`} onClick={() => setToDelete(a)} sx={{ '&:hover': { color: 'primary.main' } }}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      <AuthorDialog
        open={!!dialog}
        author={dialog?.author ?? null}
        onClose={() => setDialog(null)}
        onSaved={(a, created) => {
          setDialog(null);
          notify(created ? `Author “${a.name}” added` : 'Author updated');
          void load();
        }}
      />
      <ConfirmDialog
        open={!!toDelete}
        title="Delete author?"
        message={
          <>
            <strong>{toDelete?.name}</strong> will be deleted
            {toDelete?.postCount ? ` and removed from ${posts(toDelete.postCount)}. Those posts keep any other authors` : ''}. This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
    </>
  );
}
