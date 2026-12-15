import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Checkbox,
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
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import DraftsOutlinedIcon from '@mui/icons-material/DraftsOutlined';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import PageHeader from '../../components/PageHeader';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { BulkAction, Paginated, Submission, SubmissionStatus, SubmissionsMeta } from '../../types';
import { formatDateTime } from '../../utils/format';
import { useDebounced } from '../../utils/useDebounced';
import { formLabel, submissionSummary } from '../../utils/submissions';
import SubmissionDrawer from './SubmissionDrawer';

/** yyyy-mm-dd (local) → ISO at the start / end of that day. */
function dayToIso(day: string, end = false): string | undefined {
  if (!day) return undefined;
  const d = new Date(`${day}T${end ? '23:59:59.999' : '00:00:00'}`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export default function SubmissionsPage() {
  const notify = useNotify();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Submission> | null>(null);
  const [meta, setMeta] = useState<SubmissionsMeta['forms']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Submission | null>(null);
  const [confirm, setConfirm] = useState<{ ids: string[] } | null>(null);
  const [exporting, setExporting] = useState(false);
  const q = useDebounced(search);

  const filters = { form, status, search: q, from: dayToIso(from), to: dayToIso(to, true) };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<Paginated<Submission>>('/submissions', { form, status, search: q, from: dayToIso(from), to: dayToIso(to, true), page: page + 1, limit }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [form, status, q, from, to, page, limit]);

  const loadMeta = useCallback(() => {
    api
      .get<SubmissionsMeta>('/submissions/meta')
      .then((m) => setMeta(m.forms))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(loadMeta, [loadMeta]);
  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [form, status, q, from, to]);

  const openSubmission = useCallback(
    async (s: Submission) => {
      setOpen(s);
      if (s.status === 'new') {
        try {
          const { submission } = await api.patch<{ submission: Submission }>(`/submissions/${s.id}`, { status: 'read' });
          setOpen((cur) => (cur?.id === s.id ? submission : cur));
          setData((d) => (d ? { ...d, items: d.items.map((i) => (i.id === s.id ? submission : i)) } : d));
          loadMeta();
        } catch {
          /* non-fatal */
        }
      }
    },
    [loadMeta],
  );

  // Deep link from the dashboard: /submissions?open=<id>
  const openId = params.get('open');
  useEffect(() => {
    if (!openId) return;
    api
      .get<{ submission: Submission }>(`/submissions/${openId}`)
      .then(({ submission }) => openSubmission(submission))
      .catch((err) => notify(errorMessage(err), 'error'))
      .finally(() => {
        params.delete('open');
        setParams(params, { replace: true });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const setStatusFor = async (s: Submission, next: SubmissionStatus) => {
    try {
      const { submission } = await api.patch<{ submission: Submission }>(`/submissions/${s.id}`, { status: next });
      setOpen(submission);
      void load();
      loadMeta();
      notify(next === 'archived' ? 'Archived' : next === 'new' ? 'Marked as unread' : 'Updated');
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const bulk = async (action: BulkAction, ids: string[]) => {
    if (!ids.length) return;
    try {
      const { affected } = await api.post<{ affected: number }>('/submissions/bulk', { ids, action });
      const verb = action === 'read' ? 'marked as read' : action === 'archive' ? 'archived' : 'deleted';
      notify(`${affected} submission${affected === 1 ? '' : 's'} ${verb}`);
      setSelected(new Set());
      if (action === 'delete' && open && ids.includes(open.id)) setOpen(null);
      void load();
      loadMeta();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      await api.download('/submissions/export', filters, 'submissions.csv');
    } catch (err) {
      notify(errorMessage(err, 'Export failed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const items = data?.items ?? [];
  const allOnPage = items.length > 0 && items.every((s) => selected.has(s.id));
  const someOnPage = items.some((s) => selected.has(s.id));
  const totalUnread = meta.reduce((n, f) => n + f.unread, 0);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <PageHeader
        title="Form submissions"
        subtitle="Every enquiry sent from the PrintFast websites."
        actions={
          <Button variant="outlined" color="secondary" startIcon={<FileDownloadOutlinedIcon />} onClick={exportCsv} disabled={exporting}>
            Export CSV
          </Button>
        }
      />

      <Card>
        <Tabs
          value={form}
          onChange={(_, v) => setForm(v)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ px: 1, borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab
            value=""
            label={
              <Badge color="primary" badgeContent={totalUnread} max={99} sx={{ '& .MuiBadge-badge': { right: -14 } }}>
                All forms
              </Badge>
            }
            sx={{ pr: totalUnread ? 4 : 2 }}
          />
          {meta.map((f) => (
            <Tab
              key={f.key}
              value={f.key}
              sx={{ pr: f.unread ? 4 : 2 }}
              label={
                <Badge color="primary" badgeContent={f.unread} max={99} sx={{ '& .MuiBadge-badge': { right: -14 } }}>
                  {formLabel(f.key)}
                </Badge>
              }
            />
          ))}
        </Tabs>

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField
            size="small"
            placeholder="Search names, emails, messages…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ flex: 1 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
          <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 150 }}>
            <MenuItem value="">All</MenuItem>
            <MenuItem value="new">New</MenuItem>
            <MenuItem value="read">Read</MenuItem>
            <MenuItem value="archived">Archived</MenuItem>
          </TextField>
          <TextField size="small" type="date" label="From" value={from} onChange={(e) => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: to || undefined } }} />
          <TextField size="small" type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: from || undefined } }} />
          {(from || to || status || search) && (
            <Button
              onClick={() => {
                setFrom('');
                setTo('');
                setStatus('');
                setSearch('');
              }}
            >
              Reset
            </Button>
          )}
        </Stack>

        {selected.size > 0 && (
          <Box sx={{ mx: 2, mb: 1.5, px: 2, py: 1, borderRadius: 2.5, bgcolor: 'primary.light', display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography sx={{ fontWeight: 600, mr: 1 }}>{selected.size} selected</Typography>
            <Button size="small" startIcon={<DraftsOutlinedIcon />} onClick={() => bulk('read', [...selected])} color="secondary">
              Mark read
            </Button>
            <Button size="small" startIcon={<ArchiveOutlinedIcon />} onClick={() => bulk('archive', [...selected])} color="secondary">
              Archive
            </Button>
            <Button size="small" startIcon={<DeleteOutlineIcon />} onClick={() => setConfirm({ ids: [...selected] })}>
              Delete
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button size="small" color="inherit" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </Box>
        )}

        {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
        {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
        <TableContainer tabIndex={0} role="region" aria-label="Form submissions">
          <Table sx={{ minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox
                    slotProps={{ input: { 'aria-label': 'Select all submissions on this page' } }}
                    checked={allOnPage}
                    indeterminate={someOnPage && !allOnPage}
                    onChange={() =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (allOnPage) items.forEach((s) => next.delete(s.id));
                        else items.forEach((s) => next.add(s.id));
                        return next;
                      })
                    }
                  />
                </TableCell>
                <TableCell>Date</TableCell>
                <TableCell>Form</TableCell>
                <TableCell>From</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                    No submissions match these filters.
                  </TableCell>
                </TableRow>
              )}
              {items.map((s) => {
                const sum = submissionSummary(s);
                const unread = s.status === 'new';
                return (
                  <TableRow key={s.id} hover selected={selected.has(s.id)} onClick={() => openSubmission(s)} sx={{ cursor: 'pointer' }}>
                    <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                      <Checkbox checked={selected.has(s.id)} onChange={() => toggle(s.id)} slotProps={{ input: { 'aria-label': `Select submission from ${sum.primary}` } }} />
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', fontWeight: unread ? 700 : 400 }}>{formatDateTime(s.createdAt)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{formLabel(s.form)}</TableCell>
                    <TableCell sx={{ maxWidth: 420 }}>
                      <Typography noWrap sx={{ fontWeight: unread ? 700 : 500 }}>
                        {sum.primary}
                      </Typography>
                      {sum.secondary && (
                        <Typography variant="body2" color="text.secondary" noWrap>
                          {sum.secondary}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusChip status={s.status} />
                    </TableCell>
                  </TableRow>
                );
              })}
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

      <SubmissionDrawer submission={open} onClose={() => setOpen(null)} onStatus={setStatusFor} onDelete={(s) => setConfirm({ ids: [s.id] })} />

      <ConfirmDialog
        open={!!confirm}
        title={confirm && confirm.ids.length > 1 ? `Delete ${confirm.ids.length} submissions?` : 'Delete submission?'}
        message="Deleted submissions cannot be recovered. Consider archiving instead."
        confirmLabel="Delete"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (confirm) await bulk('delete', confirm.ids);
          setConfirm(null);
        }}
      />
    </>
  );
}
