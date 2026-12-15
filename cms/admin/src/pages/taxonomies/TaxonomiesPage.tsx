import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Box,
  Button,
  Card,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  LinearProgress,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import PageHeader from '../../components/PageHeader';
import FormTextField from '../../components/FormTextField';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { TaxonomyKind, TaxonomyTerm } from '../../types';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';

const NOUN: Record<TaxonomyKind, { one: string; many: string; One: string; Many: string }> = {
  category: { one: 'category', many: 'categories', One: 'Category', Many: 'Categories' },
  tag: { one: 'tag', many: 'tags', One: 'Tag', Many: 'Tags' },
};

const posts = (n: number) => `${n} post${n === 1 ? '' : 's'}`;

interface TermValues {
  name: string;
  description: string;
}

const termSchema: yup.ObjectSchema<TermValues> = yup.object({
  name: yup.string().trim().required('Name is required').max(60, 'Keep the name under 60 characters'),
  description: yup.string().trim().defined().max(300, 'Keep the description under 300 characters'),
});

function TermDialog({
  kind,
  term,
  open,
  onClose,
  onSaved,
}: {
  kind: TaxonomyKind;
  term: TaxonomyTerm | null;
  open: boolean;
  onClose: () => void;
  onSaved: (item: TaxonomyTerm, updatedPosts: number, created: boolean) => void;
}) {
  const noun = NOUN[kind];
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<TermValues>({
    ...FORM_MODES,
    resolver: yupResolver(termSchema),
    defaultValues: { name: '', description: '' },
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    reset({ name: term?.name ?? '', description: term?.description ?? '' });
  }, [open, term, reset]);

  const save = handleSubmit(async (v) => {
    setError(null);
    const body = { name: v.name.trim(), description: v.description.trim() };
    try {
      if (term) {
        const res = await api.put<{ item: TaxonomyTerm; updatedPosts: number }>(`/taxonomies/${kind}/${term.id}`, body);
        onSaved(res.item, res.updatedPosts, false);
      } else {
        const res = await api.post<{ item: TaxonomyTerm }>(`/taxonomies/${kind}`, body);
        onSaved(res.item, 0, true);
      }
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['name', 'description'])) setError(errorMessage(err));
    }
  });

  const renaming = !!term && term.postCount > 0;

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <Box component="form" noValidate onSubmit={save}>
        <DialogTitle>{term ? `Edit ${noun.one}` : `Add ${noun.one}`}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="name" label="Name" required autoFocus counter={60} />
            <FormTextField control={control} name="description" label="Description (optional)" multiline minRows={3} counter={300} />
            {renaming && (
              <Typography variant="body2" color="text.secondary">
                Renaming updates this {noun.one} on all {posts(term.postCount)} that use it.
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {term ? 'Save' : `Add ${noun.one}`}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function TermsTab({ kind }: { kind: TaxonomyKind }) {
  const notify = useNotify();
  const noun = NOUN[kind];
  const [items, setItems] = useState<TaxonomyTerm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{ term: TaxonomyTerm | null } | null>(null);
  const [toDelete, setToDelete] = useState<TaxonomyTerm | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ items: TaxonomyTerm[] }>(`/taxonomies/${kind}`);
      setItems(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((t) => t.name.toLowerCase().includes(needle) || t.slug.includes(needle) || t.description.toLowerCase().includes(needle));
  }, [items, search]);

  const remove = async () => {
    if (!toDelete) return;
    try {
      const res = await api.del<{ ok: boolean; updatedPosts: number }>(`/taxonomies/${kind}/${toDelete.id}`);
      notify(res?.updatedPosts ? `${noun.One} deleted and removed from ${posts(res.updatedPosts)}` : `${noun.One} deleted`);
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const showDescription = kind === 'category';
  const cols = showDescription ? 5 : 4;

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ p: 2 }}>
        <TextField
          size="small"
          placeholder={`Search ${noun.many}`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1 }}
          slotProps={{
            input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
            htmlInput: { 'aria-label': `Search ${noun.many}` },
          }}
        />
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ term: null })}>
          Add {noun.one}
        </Button>
      </Stack>
      {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
      {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
      {!loading && !error && items.length === 0 ? (
        <Box sx={{ textAlign: 'center', py: 6, px: 2 }}>
          <LocalOfferOutlinedIcon sx={{ fontSize: 44, color: 'text.secondary' }} />
          <Typography variant="h6" component="p" sx={{ mt: 1 }}>
            No {noun.many} yet
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            Add one here, or type a new one on a blog post.
          </Typography>
        </Box>
      ) : (
        <TableContainer tabIndex={0} role="region" aria-label={noun.Many}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Slug</TableCell>
                {showDescription && <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Description</TableCell>}
                <TableCell>Posts</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={cols} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                    No {noun.many} match “{search}”.
                  </TableCell>
                </TableRow>
              )}
              {shown.map((t) => (
                <TableRow key={t.id} hover>
                  <TableCell sx={{ maxWidth: { xs: 140, sm: 260 } }}>
                    <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{t.name}</Typography>
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, color: 'text.secondary', overflowWrap: 'anywhere' }}>{t.slug}</TableCell>
                  {showDescription && (
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, maxWidth: 360, color: t.description ? undefined : 'text.secondary' }}>
                      <Typography variant="body2" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {t.description || '—'}
                      </Typography>
                    </TableCell>
                  )}
                  <TableCell>
                    <Typography variant="body2" sx={{ whiteSpace: { sm: 'nowrap' } }}>
                      {posts(t.postCount)}
                      <Box component="span" sx={{ color: 'text.secondary' }}>
                        {' '}
                        · {t.publishedCount} published
                      </Box>
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <Tooltip title="Edit">
                      <IconButton size="small" aria-label={`Edit ${noun.one} ${t.name}`} onClick={() => setDialog({ term: t })}>
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete">
                      <IconButton size="small" aria-label={`Delete ${noun.one} ${t.name}`} onClick={() => setToDelete(t)} sx={{ '&:hover': { color: 'primary.main' } }}>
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

      <TermDialog
        kind={kind}
        term={dialog?.term ?? null}
        open={!!dialog}
        onClose={() => setDialog(null)}
        onSaved={(item, updatedPosts, created) => {
          setDialog(null);
          notify(created ? `${noun.One} “${item.name}” added` : updatedPosts ? `${noun.One} updated · updated ${posts(updatedPosts)}` : `${noun.One} updated`);
          void load();
        }}
      />
      <ConfirmDialog
        open={!!toDelete}
        title={`Delete ${noun.one}?`}
        message={
          <>
            <strong>{toDelete?.name}</strong> will be deleted
            {toDelete?.postCount ? ` and removed from ${posts(toDelete.postCount)} (${toDelete.publishedCount} published)` : ''}. The posts themselves are
            kept. This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
    </>
  );
}

export default function TaxonomiesPage() {
  const [params, setParams] = useSearchParams();
  const kind: TaxonomyKind = params.get('tab') === 'tags' ? 'tag' : 'category';

  return (
    <>
      <PageHeader
        title="Categories & tags"
        subtitle="Organise blog posts. Renaming or deleting one here updates every post that uses it."
        actions={
          <Button component={RouterLink} to="/posts" variant="outlined" color="secondary">
            Blog posts
          </Button>
        }
      />
      <Card>
        <Tabs
          value={kind}
          onChange={(_, v: TaxonomyKind) => setParams(v === 'tag' ? { tab: 'tags' } : {}, { replace: true })}
          aria-label="Categories or tags"
          sx={{ px: 1, borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab value="category" label="Categories" id="tax-tab-category" aria-controls="tax-panel" />
          <Tab value="tag" label="Tags" id="tax-tab-tag" aria-controls="tax-panel" />
        </Tabs>
        <Box id="tax-panel" role="tabpanel" aria-labelledby={`tax-tab-${kind}`}>
          <TermsTab key={kind} kind={kind} />
        </Box>
      </Card>
    </>
  );
}
