import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import FormTextField from '../../components/FormTextField';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { formatNumber, timeAgo } from '../../utils/format';
import { SettingsSection, SwitchRow } from './seo/parts';

// Server: cms/server/src/lib/redirects.ts, routes/redirects.ts.
type RedirectType = 301 | 302 | 307 | 308;
type RedirectSite = 'main' | 'shop' | 'all';

interface Redirect {
  id: string;
  from: string;
  to: string;
  type: RedirectType;
  site: RedirectSite;
  enabled: boolean;
  hits: number;
  lastHitAt: string | null;
  note: string;
}

interface TestResult {
  site: 'main' | 'shop';
  path: string;
  matched: boolean;
  hops: Array<{ from: string; to: string; type: number }>;
  loop: boolean;
  final: string | null;
}

const TYPE_LABEL: Record<RedirectType, string> = {
  301: '301 · Permanent',
  302: '302 · Temporary',
  307: '307 · Temporary (keeps method)',
  308: '308 · Permanent (keeps method)',
};
const SITE_LABEL: Record<RedirectSite, string> = { all: 'Both sites', main: 'print-fast.com', shop: 'shop.print-fast.com' };

const schema = yup.object({
  from: yup
    .string()
    .trim()
    .required('Enter the old address, like /old-page/')
    .max(500)
    .test('from', 'Use a path that starts with /, like /old-page/ (end with * to match everything under it)', (v) => !!v && /^\/[^\s?#]*\*?$/.test(v) && !v.slice(0, -1).includes('*'))
    .test('reserved', 'The admin, API and media addresses cannot be redirected', (v) => !v || !/^\/(admin|api|media)(\/|\*|$)/i.test(v)),
  to: yup
    .string()
    .trim()
    .required('Enter where it should go')
    .max(1000)
    .test('to', 'Use a path like /new-page/ or a full https:// link', (v) => !!v && /^(\/(?!\/)|https?:\/\/)[^\s]*$/i.test(v)),
  type: yup.number().oneOf([301, 302, 307, 308]).required() as yup.Schema<RedirectType>,
  site: yup.string().oneOf(['main', 'shop', 'all']).required() as yup.Schema<RedirectSite>,
  enabled: yup.boolean().defined(),
  note: yup.string().trim().max(300, 'Keep the note under 300 characters').defined(),
});
type Values = yup.InferType<typeof schema>;
const BLANK: Values = { from: '', to: '', type: 301, site: 'all', enabled: true, note: '' };

function RedirectDialog({ open, initial, onClose, onSaved }: { open: boolean; initial: Redirect | null; onClose: () => void; onSaved: (warnings: string[]) => void }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
    defaultValues: BLANK,
  });

  useEffect(() => {
    if (open) {
      setError(null);
      reset(initial ? { from: initial.from, to: initial.to, type: initial.type, site: initial.site, enabled: initial.enabled, note: initial.note } : BLANK);
    }
  }, [open, initial, reset]);

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      const r = initial ? await api.put<{ warnings: string[] }>(`/redirects/${initial.id}`, v) : await api.post<{ warnings: string[] }>('/redirects', v);
      onSaved(r.warnings ?? []);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['from', 'to', 'type', 'site', 'note'])) setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="sm" fullWidth aria-labelledby="redirect-dialog-title">
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="redirect-dialog-title">{initial ? 'Edit redirect' : 'Add a redirect'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="from" label="Old address (from)" required placeholder="/old-page/" autoFocus helperText="A path on the site. End with * to redirect everything under it, e.g. /old-blog/*" />
            <FormTextField control={control} name="to" label="New address (to)" required placeholder="/new-page/ or https://…" helperText="With a * in “from”, a * here is replaced by the rest of the old address." />
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="type" label="Type" select>
                  {([301, 302, 307, 308] as const).map((t) => (
                    <MenuItem key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </MenuItem>
                  ))}
                </FormTextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <FormTextField control={control} name="site" label="Website" select>
                  {(['all', 'main', 'shop'] as const).map((s) => (
                    <MenuItem key={s} value={s}>
                      {SITE_LABEL[s]}
                    </MenuItem>
                  ))}
                </FormTextField>
              </Grid>
            </Grid>
            <FormTextField control={control} name="note" label="Note" counter={300} placeholder="Why this redirect exists (optional)" />
            <SwitchRow control={control} name="enabled" title="Active" description="Inactive redirects are kept but not applied." />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {initial ? 'Update' : 'Add redirect'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export default function RedirectsTab() {
  const notify = useNotify();
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Redirect[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [siteFilter, setSiteFilter] = useState<'any' | RedirectSite>('any');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [dialog, setDialog] = useState<{ open: boolean; item: Redirect | null }>({ open: false, item: null });
  const [remove, setRemove] = useState<Redirect | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ added: number; updated: number; skipped: number; errors: Array<{ row: number; error: string }> } | null>(null);
  const [testUrl, setTestUrl] = useState('');
  const [testSite, setTestSite] = useState<'main' | 'shop'>('main');
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ items: Redirect[]; warnings: string[] }>('/redirects');
      setItems(r.items);
      setWarnings(r.warnings);
    } catch (err) {
      setError(errorMessage(err));
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items ?? []).filter((r) => (siteFilter === 'any' || r.site === siteFilter) && (!q || r.from.includes(q) || r.to.toLowerCase().includes(q) || r.note.toLowerCase().includes(q)));
  }, [items, search, siteFilter]);

  const toggle = async (r: Redirect) => {
    try {
      const res = await api.put<{ warnings: string[] }>(`/redirects/${r.id}`, { from: r.from, to: r.to, type: r.type, site: r.site, enabled: !r.enabled, note: r.note });
      setWarnings(res.warnings ?? []);
      await load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const onImport = async (file: File) => {
    setImporting(true);
    setImportResult(null);
    try {
      const csv = await file.text();
      const r = await api.post<{ added: number; updated: number; skipped: number; errors: Array<{ row: number; error: string }>; warnings: string[] }>('/redirects/import', { csv, mode: importMode });
      setImportResult(r);
      setWarnings(r.warnings ?? []);
      notify(`Imported: ${r.added} added, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped` : ''}`);
      await load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runTest = async () => {
    if (!testUrl.trim()) return;
    setTesting(true);
    try {
      setTest(await api.post<TestResult>('/redirects/test', { url: testUrl.trim(), site: testSite }));
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setTesting(false);
    }
  };

  if (!items) return <LoadingScreen />;

  return (
    <Stack spacing={3}>
      <Alert severity="info">
        Redirects apply to page addresses on print-fast.com, shop.print-fast.com and the blog, before any page is served. Addresses of files (images, PDFs, scripts) go straight to the website and cannot be redirected here.
        Use <strong>301</strong> for pages that moved for good, <strong>302</strong> while something is temporary.
      </Alert>
      {error && <Alert severity="error">{error}</Alert>}
      {warnings.length > 0 && (
        <Alert severity="warning">
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            Redirect chains slow visitors and search engines down:
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {warnings.slice(0, 8).map((w) => (
              <li key={w}>{w}</li>
            ))}
          </Box>
        </Alert>
      )}

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { md: 'center' } }}>
            <TextField
              size="small"
              placeholder="Search addresses and notes"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search redirects' } }}
              sx={{ flex: 1, maxWidth: { md: 360 } }}
            />
            <TextField select size="small" label="Website" value={siteFilter} onChange={(e) => setSiteFilter(e.target.value as typeof siteFilter)} sx={{ minWidth: 180 }}>
              <MenuItem value="any">All</MenuItem>
              {(['all', 'main', 'shop'] as const).map((s) => (
                <MenuItem key={s} value={s}>
                  {SITE_LABEL[s]}
                </MenuItem>
              ))}
            </TextField>
            <Box sx={{ flex: 1 }} />
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, item: null })}>
              Add redirect
            </Button>
          </Stack>

          <TableContainer>
            <Table size="small" aria-label="Redirects">
              <TableHead>
                <TableRow>
                  <TableCell>From</TableCell>
                  <TableCell>To</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Website</TableCell>
                  <TableCell align="right">Hits</TableCell>
                  <TableCell>Active</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage).map((r) => (
                  <TableRow key={r.id} hover sx={{ opacity: r.enabled ? 1 : 0.55 }}>
                    <TableCell sx={{ fontFamily: 'monospace', wordBreak: 'break-all', maxWidth: 260 }}>
                      {r.from}
                      {r.note && (
                        <Typography variant="caption" color="text.secondary" component="div" sx={{ fontFamily: 'inherit' }}>
                          {r.note}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', wordBreak: 'break-all', maxWidth: 300 }}>{r.to}</TableCell>
                    <TableCell>
                      <Chip size="small" label={r.type} color={r.type === 301 || r.type === 308 ? 'primary' : 'default'} variant="outlined" />
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{SITE_LABEL[r.site]}</TableCell>
                    <TableCell align="right">
                      <Tooltip title={r.lastHitAt ? `Last used ${timeAgo(r.lastHitAt)}` : 'Not used yet'}>
                        <span>{formatNumber(r.hits)}</span>
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <Switch size="small" checked={r.enabled} onChange={() => void toggle(r)} slotProps={{ input: { 'aria-label': `${r.enabled ? 'Deactivate' : 'Activate'} redirect from ${r.from}` } }} />
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <IconButton size="small" onClick={() => setDialog({ open: true, item: r })} aria-label={`Edit redirect from ${r.from}`}>
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                      <IconButton size="small" onClick={() => setRemove(r)} aria-label={`Delete redirect from ${r.from}`}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
                {!filtered.length && (
                  <TableRow>
                    <TableCell colSpan={7} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                      {items.length ? 'No redirects match.' : 'No redirects yet.'}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={filtered.length}
            page={page}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            rowsPerPageOptions={[25, 50, 100]}
          />
        </CardContent>
      </Card>

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <SettingsSection id="redirect-test" title="Test an address" description="See where an address ends up, hop by hop, with the saved redirects.">
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                size="small"
                label="Address"
                placeholder="/old-page/ or https://print-fast.com/old-page/"
                value={testUrl}
                onChange={(e) => setTestUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void runTest()}
                sx={{ flex: 1 }}
              />
              <TextField select size="small" label="Website" value={testSite} onChange={(e) => setTestSite(e.target.value as 'main' | 'shop')} sx={{ minWidth: 170 }}>
                <MenuItem value="main">print-fast.com</MenuItem>
                <MenuItem value="shop">shop.print-fast.com</MenuItem>
              </TextField>
              <Button variant="outlined" color="secondary" onClick={() => void runTest()} disabled={testing || !testUrl.trim()} startIcon={testing ? <CircularProgress size={14} /> : undefined}>
                Test
              </Button>
            </Stack>
            {test && (
              <Box sx={{ mt: 2 }} aria-live="polite">
                {!test.matched ? (
                  <Alert severity="info">No redirect applies to {test.path}. The page is served as usual.</Alert>
                ) : (
                  <Stack spacing={1}>
                    {test.hops.map((h, i) => (
                      <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', fontFamily: 'monospace', fontSize: 13 }}>
                        <span>{h.from}</span>
                        <ArrowForwardIcon fontSize="small" color="action" aria-label="redirects to" />
                        <Chip size="small" label={h.type} />
                        <span>{h.to}</span>
                      </Box>
                    ))}
                    {test.loop ? (
                      <Alert severity="error">This address loops. Fix the redirects above.</Alert>
                    ) : test.hops.length > 1 ? (
                      <Alert severity="warning">{test.hops.length} hops. Point the first redirect straight at {test.final}.</Alert>
                    ) : (
                      <Alert severity="success">Lands on {test.final} in one hop.</Alert>
                    )}
                  </Stack>
                )}
              </Box>
            )}
          </SettingsSection>
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <SettingsSection id="redirect-csv" title="Import & export (CSV)" description="Columns: from, to, type, site (main, shop or all), enabled, note. Only from and to are required.">
            <Stack spacing={2}>
              <ToggleButtonGroup exclusive size="small" value={importMode} onChange={(_, v) => v && setImportMode(v)} aria-label="Import mode">
                <ToggleButton value="merge">Add & update</ToggleButton>
                <ToggleButton value="replace">Replace all</ToggleButton>
              </ToggleButtonGroup>
              <Typography variant="body2" color="text.secondary">
                {importMode === 'merge' ? 'Rows with an address already listed update that redirect; new rows are added.' : 'Every existing redirect is removed and replaced by the file.'}
              </Typography>
              <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', gap: 1.5 }}>
                <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && void onImport(e.target.files[0])} />
                <Button variant="outlined" startIcon={importing ? <CircularProgress size={14} /> : <FileUploadOutlinedIcon />} disabled={importing} onClick={() => fileRef.current?.click()}>
                  Import CSV
                </Button>
                <Button
                  variant="outlined"
                  color="secondary"
                  startIcon={<FileDownloadOutlinedIcon />}
                  onClick={() => api.download('/redirects/export', undefined, 'redirects.csv').catch((err) => notify(errorMessage(err), 'error'))}
                >
                  Export CSV
                </Button>
              </Stack>
              {importResult && importResult.errors.length > 0 && (
                <Alert severity="warning">
                  {importResult.skipped} row{importResult.skipped === 1 ? '' : 's'} skipped:
                  <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                    {importResult.errors.slice(0, 10).map((e) => (
                      <li key={e.row}>
                        Row {e.row}: {e.error}
                      </li>
                    ))}
                  </Box>
                </Alert>
              )}
            </Stack>
          </SettingsSection>
        </Grid>
      </Grid>

      <RedirectDialog
        open={dialog.open}
        initial={dialog.item}
        onClose={() => setDialog({ open: false, item: null })}
        onSaved={(w) => {
          setDialog({ open: false, item: null });
          setWarnings(w);
          notify('Redirect saved');
          void load();
        }}
      />
      <ConfirmDialog
        open={!!remove}
        title="Delete this redirect?"
        message={remove ? `${remove.from} will no longer redirect to ${remove.to}.` : ''}
        confirmLabel="Delete"
        onClose={() => setRemove(null)}
        onConfirm={async () => {
          if (!remove) return;
          try {
            await api.del(`/redirects/${remove.id}`);
            notify('Redirect deleted');
            await load();
          } catch (err) {
            notify(errorMessage(err), 'error');
          }
          setRemove(null);
        }}
      />
    </Stack>
  );
}
