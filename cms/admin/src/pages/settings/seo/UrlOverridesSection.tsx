import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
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
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { useNotify } from '../../../components/Notify';
import SeoOverrideDialog, { SITE_HOSTS, type SeoOverrideTarget } from '../../../components/seo/SeoOverrideDialog';
import { api, ApiError, errorMessage } from '../../../api/client';
import type { SeoOverride } from '../../../types';
import { timeAgo } from '../../../utils/format';
import { useDebounced } from '../../../utils/useDebounced';
import { SettingsSection } from './parts';

/** What an override changes, as short chips. */
function changes(o: SeoOverride): string[] {
  const out: string[] = [];
  if (o.seoTitle) out.push('Title');
  if (o.seoDescription) out.push('Description');
  if (o.seoKeywords) out.push('Keywords');
  if (o.ogTitle || o.ogDescription || o.ogImage) out.push('Social');
  if (o.canonical) out.push('Canonical');
  if (o.noindex) out.push('noindex');
  if (o.nofollow) out.push('nofollow');
  if (o.schemaJson) out.push('Structured data');
  return out;
}

export default function UrlOverridesSection() {
  const notify = useNotify();
  const [items, setItems] = useState<SeoOverride[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState('');
  const [site, setSite] = useState('');
  const [dialog, setDialog] = useState<{ target: SeoOverrideTarget | null } | null>(null);
  const [toDelete, setToDelete] = useState<SeoOverride | null>(null);
  const q = useDebounced(search.trim(), 300);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ items: SeoOverride[] }>('/seo/overrides', { site, search: q });
      setItems(res.items ?? []);
      setMissing(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setMissing(true);
      else setError(errorMessage(err));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [site, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async () => {
    if (!toDelete) return;
    try {
      await api.del(`/seo/overrides/${toDelete.id}`);
      notify('Override removed; the page uses its original SEO again');
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err, 'Could not remove the override'), 'error');
    }
  };

  return (
    <SettingsSection
      id="seo-overrides"
      title="URL overrides"
      description="Change the SEO of any address on the sites, such as built-in pages, blog category pages or the home page, without editing the page itself. CMS pages and posts keep their SEO in their own editor."
    >
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <TextField
          size="small"
          placeholder="Search address or title"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            },
            htmlInput: { 'aria-label': 'Search URL overrides' },
          }}
        />
        <TextField select size="small" label="Website" value={site} onChange={(e) => setSite(e.target.value)} sx={{ minWidth: 200 }}>
          <MenuItem value="">Both websites</MenuItem>
          <MenuItem value="main">print-fast.com</MenuItem>
          <MenuItem value="shop">shop.print-fast.com</MenuItem>
        </TextField>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ target: null })}>
          Add override
        </Button>
      </Stack>
      {loading && <LinearProgress sx={{ height: 3, borderRadius: 0 }} />}
      {missing && <Alert severity="warning">URL overrides are not available on the server yet. They will appear here once it is updated.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {!missing && !error && (
        <TableContainer tabIndex={0} role="region" aria-label="URL overrides" sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Address</TableCell>
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Changes</TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Updated</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
                    {q || site ? 'No overrides match these filters.' : 'No URL overrides yet. Every page uses its built-in or CMS SEO.'}
                  </TableCell>
                </TableRow>
              )}
              {items.map((o) => {
                const label = `${SITE_HOSTS[o.site] ?? o.site}${o.path}`;
                const list = changes(o);
                return (
                  <TableRow key={o.id} hover>
                    <TableCell sx={{ maxWidth: { xs: 180, sm: 360 } }}>
                      <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{o.path}</Typography>
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {SITE_HOSTS[o.site] ?? o.site}
                        {o.seoTitle ? ` · ${o.seoTitle}` : ''}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                        {list.length ? list.map((c) => <Chip key={c} size="small" label={c} variant="outlined" />) : <Typography variant="body2" color="text.secondary">Nothing set</Typography>}
                      </Box>
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap' }}>{o.updatedAt ? timeAgo(o.updatedAt) : '—'}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Tooltip title="Edit">
                        <IconButton size="small" aria-label={`Edit SEO for ${label}`} onClick={() => setDialog({ target: { site: o.site, path: o.path } })}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Remove">
                        <IconButton size="small" aria-label={`Remove SEO override for ${label}`} onClick={() => setToDelete(o)} sx={{ '&:hover': { color: 'primary.main' } }}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <SeoOverrideDialog open={!!dialog} target={dialog?.target ?? null} onClose={() => setDialog(null)} onSaved={() => void load()} />
      <ConfirmDialog
        open={!!toDelete}
        title="Remove this override?"
        message={toDelete ? `${SITE_HOSTS[toDelete.site] ?? toDelete.site}${toDelete.path} goes back to its original SEO.` : ''}
        confirmLabel="Remove"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
    </SettingsSection>
  );
}
