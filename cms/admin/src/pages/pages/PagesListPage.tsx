import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  LinearProgress,
  MenuItem,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import WebOutlinedIcon from '@mui/icons-material/WebOutlined';
import TravelExploreIcon from '@mui/icons-material/TravelExplore';
import AutoAwesomeMosaicOutlinedIcon from '@mui/icons-material/AutoAwesomeMosaicOutlined';
import { useFeature } from '../../features/FeaturesContext';
import { useSite } from '../../features/SiteContext';
import SeoOverrideDialog, { type SeoOverrideTarget } from '../../components/seo/SeoOverrideDialog';
import PageHeader from '../../components/PageHeader';
import ImportPageJsonButton from '../../components/history/ImportPageJsonButton';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { CmsPage, Paginated, SitePage } from '../../types';
import { timeAgo } from '../../utils/format';
import { useDebounced } from '../../utils/useDebounced';
import { publicUrl, previewUrl, siteHost } from './pageForm';

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;

function SiteChip({ site }: { site: string }) {
  return <Chip size="small" variant="outlined" label={site === 'shop' ? 'Shop' : 'Main site'} color={site === 'shop' ? 'secondary' : 'default'} />;
}

function CmsPagesTab() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const { site: currentSite } = useSite();
  const [siteFilter, setSiteFilter] = useState<string>(currentSite);
  useEffect(() => setSiteFilter(currentSite), [currentSite]);
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<CmsPage> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<CmsPage | null>(null);
  const liveOn = useFeature('pages.liveEditor');
  const legacyOn = useFeature('pages.legacyEditor');
  const q = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<Paginated<CmsPage>>('/pages', { search: q, status, site: siteFilter, page: page + 1, limit }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [q, status, siteFilter, page, limit]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(0), [q, status, siteFilter]);

  const duplicate = async (p: CmsPage) => {
    try {
      const { page: copy } = await api.post<{ page: CmsPage }>(`/pages/${p.id}/duplicate`);
      notify('Draft copy created');
      navigate(`/pages/${copy.id}`);
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      await api.del(`/pages/${toDelete.id}`);
      notify(toDelete.source ? 'Page deleted. The built-in page is back.' : 'Page deleted');
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const items = data?.items ?? [];
  const filtered = !!(q || status || siteFilter);

  return (
    <>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
        <TextField
          size="small"
          placeholder="Search title or URL"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1 }}
          slotProps={{
            input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
            htmlInput: { 'aria-label': 'Search pages' },
          }}
        />
        <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="">All statuses</MenuItem>
          <MenuItem value="published">Published</MenuItem>
          <MenuItem value="draft">Draft</MenuItem>
        </TextField>
        <TextField select size="small" label="Website" value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} sx={{ minWidth: 200 }}>
          <MenuItem value="">Both websites</MenuItem>
          <MenuItem value="main">print-fast.com</MenuItem>
          <MenuItem value="shop">shop.print-fast.com</MenuItem>
        </TextField>
      </Stack>
      {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
      {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
      {!loading && !error && items.length === 0 && !filtered ? (
        <Box sx={{ textAlign: 'center', py: 6, px: 2 }}>
          <WebOutlinedIcon sx={{ fontSize: 44, color: 'text.secondary' }} />
          <Typography variant="h6" component="p" sx={{ mt: 1 }}>
            No pages yet
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5, mb: 2, maxWidth: 460, mx: 'auto' }}>
            Build a new page from sections, or open the Site pages tab to edit one of the existing website pages.
          </Typography>
          <Button component={RouterLink} to="/pages/new" variant="contained" startIcon={<AddIcon />}>
            New page
          </Button>
        </Box>
      ) : (
        <>
          <TableContainer tabIndex={0} role="region" aria-label="Website pages">
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Page</TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Site</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Sections</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Updated</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!loading && items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                      No pages match these filters.
                    </TableCell>
                  </TableRow>
                )}
                {items.map((p) => (
                  <TableRow key={p.id} hover>
                    <TableCell sx={{ maxWidth: { xs: 180, sm: 360 } }}>
                      <Typography
                        component={RouterLink}
                        to={`/pages/${p.id}`}
                        sx={{ fontWeight: 600, color: 'text.primary', textDecoration: 'none', display: 'block', '&:hover': { color: 'primary.main' } }}
                        noWrap
                      >
                        {p.title || '(untitled)'}
                      </Typography>
                      <Typography variant="body2" color="text.secondary" noWrap>
                        <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>
                          {siteHost(p.site)}
                        </Box>
                        {p.path}
                      </Typography>
                      {p.source && <Chip size="small" label="Replaces built-in page" color="info" variant="outlined" sx={{ mt: 0.5 }} />}
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                      <SiteChip site={p.site} />
                    </TableCell>
                    <TableCell>
                      <StatusChip status={p.status} />
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{p.sectionCount}</TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, whiteSpace: 'nowrap' }}>{timeAgo(p.updatedAt)}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {(legacyOn || !liveOn) && (
                        <Tooltip title={liveOn ? 'Edit (legacy editor)' : 'Edit'}>
                          <IconButton component={RouterLink} to={`/pages/${p.id}`} size="small" aria-label={`Edit ${p.title}${liveOn ? ' in the legacy editor' : ''}`}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                      {liveOn && (
                        <Tooltip title="Live editor">
                          <IconButton component={RouterLink} to={`/pages/${p.id}/live`} size="small" aria-label={`Edit ${p.title} in the live editor`}>
                            <AutoAwesomeMosaicOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                      <Tooltip title={p.status === 'published' ? 'View live' : 'Preview draft'}>
                        <IconButton
                          href={p.status === 'published' ? publicUrl(p.site, p.slug) : previewUrl(p.id)}
                          target="_blank"
                          rel="noopener"
                          size="small"
                          aria-label={`${p.status === 'published' ? 'View' : 'Preview'} ${p.title} (opens in a new tab)`}
                        >
                          {p.status === 'published' ? <OpenInNewIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Duplicate">
                        <IconButton size="small" onClick={() => duplicate(p)} aria-label={`Duplicate ${p.title}`}>
                          <ContentCopyOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton size="small" onClick={() => setToDelete(p)} aria-label={`Delete ${p.title}`} sx={{ '&:hover': { color: 'primary.main' } }}>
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
        </>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete page?"
        message={
          <>
            <strong>{toDelete?.title}</strong> will be permanently deleted
            {toDelete?.source
              ? ` and the original built-in page at ${siteHost(toDelete.site)}${toDelete.source.path} will be shown again`
              : toDelete?.status === 'published'
                ? ' and removed from the website'
                : ''}
            . This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
    </>
  );
}

function SitePagesTab() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [items, setItems] = useState<SitePage[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { site: currentSite } = useSite();
  const [site, setSite] = useState<string>(currentSite);
  useEffect(() => setSite(currentSite), [currentSite]);
  const [search, setSearch] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const [seoFor, setSeoFor] = useState<SeoOverrideTarget | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ items: SitePage[]; errors: string[] }>('/pages/site-pages', refresh ? { refresh: 1 } : undefined);
      setItems(res.items);
      setErrors(res.errors ?? []);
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
    return items.filter((p) => (!site || p.site === site) && (!needle || p.title.toLowerCase().includes(needle) || p.path.toLowerCase().includes(needle)));
  }, [items, site, search]);

  const edit = async (p: SitePage) => {
    if (p.pageId) {
      navigate(`/pages/${p.pageId}`);
      return;
    }
    const key = `${p.site}:${p.path}`;
    setOpening(key);
    try {
      const res = await api.post<{ page: CmsPage; existing?: boolean }>('/pages/import', { site: p.site, path: p.path });
      if (!res.existing) notify('Page copied into the editor as a draft');
      navigate(`/pages/${res.page.id}`);
    } catch (err) {
      notify(errorMessage(err, 'Could not open this page in the editor'), 'error');
    } finally {
      setOpening(null);
    }
  };

  return (
    <>
      <Box sx={{ px: 2, pt: 2 }}>
        <Alert severity="info">
          These pages are built into the website code. Choose <strong>Edit</strong> to copy one into the page editor as a draft. Nothing changes on the
          live site until you publish it; then the CMS version replaces the built-in page. Set it back to draft or delete it to restore the original. To change only the search and sharing details, choose <strong>SEO</strong>.
        </Alert>
      </Box>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
        <TextField
          size="small"
          placeholder="Search title or path"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1 }}
          slotProps={{
            input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
            htmlInput: { 'aria-label': 'Search site pages' },
          }}
        />
        <TextField select size="small" label="Website" value={site} onChange={(e) => setSite(e.target.value)} sx={{ minWidth: 200 }}>
          <MenuItem value="">Both websites</MenuItem>
          <MenuItem value="main">print-fast.com</MenuItem>
          <MenuItem value="shop">shop.print-fast.com</MenuItem>
        </TextField>
        <Button variant="outlined" color="secondary" startIcon={<RefreshIcon />} onClick={() => void load(true)} disabled={loading}>
          Refresh
        </Button>
      </Stack>
      {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
      {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
      {errors.length > 0 && (
        <Alert severity="warning" sx={{ mx: 2, mb: 2 }}>
          Some page lists could not be loaded: {errors.join('; ')}
        </Alert>
      )}
      <TableContainer tabIndex={0} role="region" aria-label="Built-in site pages">
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Page</TableCell>
              <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Website</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {!loading && shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                  {items.length ? 'No pages match these filters.' : 'No built-in pages found.'}
                </TableCell>
              </TableRow>
            )}
            {shown.map((p) => {
              const key = `${p.site}:${p.path}`;
              return (
                <TableRow key={key} hover>
                  <TableCell sx={{ maxWidth: { xs: 170, sm: 420 } }}>
                    <Typography sx={{ fontWeight: 600 }} noWrap>
                      {p.title}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>
                      <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>
                        {siteHost(p.site)}
                      </Box>
                      {p.path}
                    </Typography>
                    {p.pageId && (
                      <Chip
                        size="small"
                        label={p.pageStatus === 'published' ? 'Replaced by CMS version' : 'CMS draft exists'}
                        color={p.pageStatus === 'published' ? 'success' : 'info'}
                        variant="outlined"
                        sx={{ mt: 0.5 }}
                      />
                    )}
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                    <SiteChip site={p.site} />
                  </TableCell>
                  <TableCell align="right">
                    <Box sx={{ display: 'inline-flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <Button
                        size="small"
                        variant={p.pageId ? 'outlined' : 'contained'}
                        startIcon={opening === key ? <CircularProgress size={14} color="inherit" /> : <EditOutlinedIcon fontSize="small" />}
                        disabled={opening !== null}
                        onClick={() => void edit(p)}
                        aria-label={`${p.pageId ? 'Open in editor' : 'Edit'}: ${p.title} (${siteHost(p.site)}${p.path})`}
                      >
                        {p.pageId ? 'Open in editor' : 'Edit'}
                      </Button>
                      {!p.pageId && (
                        <Button
                          size="small"
                          variant="outlined"
                          color="secondary"
                          startIcon={<TravelExploreIcon fontSize="small" />}
                          onClick={() => setSeoFor({ site: p.site, path: p.path, title: p.title })}
                        >
                          SEO
                          <Box component="span" sx={visuallyHidden}>
                            : {p.title} ({siteHost(p.site)}{p.path})
                          </Box>
                        </Button>
                      )}
                      <Button size="small" color="secondary" href={p.url} target="_blank" rel="noopener" endIcon={<OpenInNewIcon fontSize="small" />}>
                        View
                        <Box component="span" sx={visuallyHidden}>
                          {p.title} (opens in a new tab)
                        </Box>
                      </Button>
                    </Box>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <SeoOverrideDialog open={!!seoFor} target={seoFor} onClose={() => setSeoFor(null)} />
    </>
  );
}

export default function PagesListPage() {
  const createOn = useFeature('pages.create');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'site' ? 'site' : 'cms';

  return (
    <>
      <PageHeader
        title="Pages"
        subtitle="Build website pages from sections, or edit the existing pages of print-fast.com and the shop."
        actions={
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <ImportPageJsonButton />
            {createOn && (
              <Button component={RouterLink} to="/pages/new" variant="contained" startIcon={<AddIcon />}>
                New page
              </Button>
            )}
          </Box>
        }
      />
      <Card>
        <Tabs
          value={tab}
          onChange={(_, v) => setParams(v === 'site' ? { tab: 'site' } : {}, { replace: true })}
          aria-label="Page lists"
          variant="scrollable"
          allowScrollButtonsMobile
          sx={{ px: 1, borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab value="cms" label="Website pages (CMS)" id="pages-tab-cms" aria-controls="pages-panel" />
          <Tab value="site" label="Site pages (built-in)" id="pages-tab-site" aria-controls="pages-panel" />
        </Tabs>
        <Box id="pages-panel" role="tabpanel" aria-labelledby={`pages-tab-${tab}`}>
          {tab === 'cms' ? <CmsPagesTab /> : <SitePagesTab />}
        </Box>
      </Card>
    </>
  );
}
