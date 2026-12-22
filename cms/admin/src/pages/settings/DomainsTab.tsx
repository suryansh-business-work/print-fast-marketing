import { useCallback, useEffect, useState } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  AlertTitle,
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
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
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
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import NetworkCheckIcon from '@mui/icons-material/NetworkCheck';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import CloudOutlinedIcon from '@mui/icons-material/CloudOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import RefreshIcon from '@mui/icons-material/Refresh';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { useFeatures } from '../../features/FeaturesContext';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { formatDate, formatDateTime, timeAgo } from '../../utils/format';
import { SettingsSection, SwitchRow } from './seo/parts';

// Server: cms/server/src/lib/domains.ts, lib/domainSync.ts, routes/domains.ts.
// Host agent: deploy/remote/pf-domain-sync.sh (Nginx + Let's Encrypt, every minute).
type SiteKey = 'main' | 'shop';
type Mode = 'serve' | 'redirect';
interface Domain {
  id: string;
  host: string;
  kind: 'domain' | 'subdomain';
  parent: string;
  site: SiteKey;
  mode: Mode;
  redirectTo: string;
  managed: true;
  notes: string;
  zoneId: string;
  createdAt: string;
  updatedAt: string;
}
interface BuiltIn {
  host: string;
  app: string;
  title: string;
  site: SiteKey | null;
  role: 'primary' | 'alias';
}
interface DnsRecord {
  type: string;
  name: string;
  host: string;
  zone: string;
  value: string;
  ttl: number;
}
interface Provider {
  name: string;
  ns: string[];
  api: 'cloudflare' | null;
  where: string;
}
interface HostResult {
  host: string;
  nginx: 'ok' | 'error' | 'pending';
  ssl: 'active' | 'pending-dns' | 'error' | 'none';
  message: string;
}
interface Cert {
  name: string;
  domains: string[];
  expiresAt: string | null;
  daysLeft: number | null;
  valid: boolean;
}
export interface SyncStatus {
  agent: { configured: boolean; lastReportAt: string | null; stale: boolean; message: string; version: string; appliedGeneration: number | null; nginxOk: boolean | null; error: string | null };
  results: HostResult[];
  certificates: Cert[];
  ssl: {
    renewWindowDays: number;
    checkEveryDays: number;
    forceRenew: string[];
    checkRequestedAt: string | null;
    forceRenewDays: number;
    lastFullCheckAt: string | null;
    nextFullCheckAt: string | null;
    lastFullCheckOutput: string;
    limits: { renewWindow: { min: number; max: number }; checkEvery: { min: number; max: number } };
  };
}
interface Loaded {
  items: Domain[];
  generation: number;
  builtIns: BuiltIn[];
  parents: string[];
  cloudflare: { connected: boolean; verifiedAt: string | null; tokenHint: string };
  server: { ipv4: string; ipv6: string; source: 'env' | 'dns' | 'none' };
  records: Record<string, DnsRecord[]>;
  builtInRecords: Record<string, DnsRecord[]>;
  providers: Record<string, Provider>;
  sync: SyncStatus;
}
interface Check {
  host: string;
  expected: { ipv4: string; ipv6: string };
  resolvers: Array<{ resolver: string; a: string[]; aaaa: string[]; cname: string[]; matches: boolean; ipv6Matches: boolean | null }>;
  propagation: { matching: number; total: number; complete: boolean };
  status: 'ok' | 'propagating' | 'mismatch' | 'missing' | 'unknown';
  https: { ok: boolean; tls: boolean; status: number; location: string; ms: number; error: string };
  records: { mx: Array<{ exchange: string; priority: number }>; txt: string[]; ns: string[]; spf: string; dmarc: string };
  mail: { domain: string; spf: string; dmarc: string; spfOk: boolean; dmarcOk: boolean } | null;
  checkedAt: string;
}
interface CfRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
  ttl: number;
  priority?: number | null;
}

const SITE_LABEL: Record<SiteKey, string> = { main: 'Main website', shop: 'Shop website' };
const STATUS: Record<Check['status'], { label: string; color: 'success' | 'warning' | 'error' | 'default' }> = {
  ok: { label: 'Pointing here', color: 'success' },
  propagating: { label: 'Propagating', color: 'warning' },
  mismatch: { label: 'Points elsewhere', color: 'error' },
  missing: { label: 'No A record', color: 'error' },
  unknown: { label: 'Server IP unknown', color: 'default' },
};
const SSL_CHIP: Record<HostResult['ssl'], { label: string; color: 'success' | 'warning' | 'error' | 'default' }> = {
  active: { label: 'HTTPS active', color: 'success' },
  'pending-dns': { label: 'Waiting for DNS', color: 'warning' },
  error: { label: 'SSL error', color: 'error' },
  none: { label: 'No certificate yet', color: 'default' },
};
const mono = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace';
const apexOf = (host: string) => host.split('.').slice(-2).join('.');
const daysColor = (d: number | null): 'error' | 'warning' | 'success' | 'default' => (d === null ? 'default' : d <= 7 ? 'error' : d <= 20 ? 'warning' : 'success');

const REDIRECT_RX = /^https?:\/\/[a-z0-9.-]+(:\d{2,5})?(\/[A-Za-z0-9._~/%+-]*)?$/i;
const HOST_RX = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;
const LABEL_RX = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const cleanHost = (v: string) => (v ? v.trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').replace(/\.$/, '') : v);

const redirectRule = yup
  .string()
  .trim()
  .max(500)
  .defined()
  .when('mode', { is: 'redirect', then: (s) => s.required('Enter where this domain redirects').matches(REDIRECT_RX, 'A full address like https://print-fast.com (letters, numbers and / only)') });

const addSchema = yup.object({
  kind: yup.string().oneOf(['domain', 'subdomain']).required() as yup.Schema<'domain' | 'subdomain'>,
  host: yup
    .string()
    .defined()
    .transform(cleanHost)
    .when('kind', { is: 'domain', then: (s) => s.required('Enter a domain, like example.com').matches(HOST_RX, 'Enter a domain name like example.com') }),
  www: yup.boolean().defined(),
  parent: yup.string().defined().when('kind', { is: 'subdomain', then: (s) => s.required('Pick the domain') }),
  label: yup
    .string()
    .trim()
    .lowercase()
    .defined()
    .when('kind', { is: 'subdomain', then: (s) => s.required('Enter the subdomain, like offers').matches(LABEL_RX, 'Letters, numbers and hyphens, like offers') }),
  site: yup.string().oneOf(['main', 'shop']).required() as yup.Schema<SiteKey>,
  mode: yup.string().oneOf(['serve', 'redirect']).required() as yup.Schema<Mode>,
  redirectTo: redirectRule,
  notes: yup.string().trim().max(500).defined(),
});
type AddValues = yup.InferType<typeof addSchema>;

const editSchema = yup.object({
  site: yup.string().oneOf(['main', 'shop']).required() as yup.Schema<SiteKey>,
  mode: yup.string().oneOf(['serve', 'redirect']).required() as yup.Schema<Mode>,
  redirectTo: redirectRule,
  notes: yup.string().trim().max(500).defined(),
});
type EditValues = yup.InferType<typeof editSchema>;

function CopyButton({ value, label }: { value: string; label: string }) {
  const notify = useNotify();
  return (
    <Tooltip title={`Copy ${label}`}>
      <IconButton
        size="small"
        aria-label={`Copy ${label}`}
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => notify(`${label} copied`),
            () => notify('Copy failed', 'error'),
          )
        }
      >
        <ContentCopyIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Tooltip>
  );
}

function RecordsTable({ records }: { records: DnsRecord[] }) {
  if (!records.length) return <Alert severity="warning">The server IP is unknown. Set CMS_SERVER_IPV4 on the server.</Alert>;
  return (
    <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
      <Table size="small" aria-label="DNS records to add">
        <TableHead>
          <TableRow>
            <TableCell>Type</TableCell>
            <TableCell>Name / Host</TableCell>
            <TableCell>Value / Points to</TableCell>
            <TableCell>TTL</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {records.map((r) => (
            <TableRow key={r.type}>
              <TableCell sx={{ fontWeight: 700 }}>{r.type}</TableCell>
              <TableCell sx={{ fontFamily: mono }}>
                {r.name} <CopyButton value={r.name} label="name" />
                {r.name !== '@' && (
                  <Typography variant="caption" color="text.secondary" component="div">
                    full name: {r.host} <CopyButton value={r.host} label="full name" />
                  </Typography>
                )}
              </TableCell>
              <TableCell sx={{ fontFamily: mono }}>
                {r.value} <CopyButton value={r.value} label="value" />
              </TableCell>
              <TableCell>{r.ttl} (1 hour)</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** Where to add the records, per DNS host. Honest about hosts without an API (Fastmail). */
function ProviderHint({ provider, host, records }: { provider?: Provider; host: string; records: DnsRecord[] }) {
  const name = records[0]?.name ?? '@';
  return (
    <Alert severity={provider?.api ? 'success' : 'info'} icon={<DnsOutlinedIcon />}>
      <AlertTitle>
        DNS for {apexOf(host)} is hosted at {provider?.name ?? 'your DNS provider'}
        {provider?.ns.length ? ` (${provider.ns.slice(0, 2).join(', ')})` : ''}
      </AlertTitle>
      {provider?.api === 'cloudflare' ? (
        <>The CMS can write the record for you through Cloudflare (below), or add it yourself at {provider.where}.</>
      ) : (
        <>
          {provider?.name === 'Fastmail' ? 'Fastmail has no public DNS API, so the record has to be added by hand: ' : 'Add the record by hand: '}
          {provider?.where ?? 'at the DNS provider'}.{' '}
          {name === '@'
            ? 'Use “@” (or leave the name empty) for the domain itself.'
            : `Most providers (Fastmail, GoDaddy, Namecheap, Cloudflare) want only the name part “${name}”; a few want the full name “${host}”.`}{' '}
          Remove any other A, AAAA or CNAME record with the same name first.
        </>
      )}
    </Alert>
  );
}

function Ok({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
      {ok ? <CheckCircleIcon color="success" fontSize="small" aria-label="OK" /> : <CancelIcon color="error" fontSize="small" aria-label="Problem" />}
      <Box sx={{ minWidth: 0 }}>{children}</Box>
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Add / edit
// ---------------------------------------------------------------------------
function AddDomainDialog({ open, parents, onClose, onSaved }: { open: boolean; parents: string[]; onClose: () => void; onSaved: (hosts: string[]) => void }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [error, setError] = useState<string | null>(null);
  const defaults: AddValues = { kind: 'domain', host: '', www: true, parent: parents.includes('print-fast.com') ? 'print-fast.com' : (parents[0] ?? ''), label: '', site: 'main', mode: 'serve', redirectTo: '', notes: '' };
  const { control, handleSubmit, reset, setValue, setError: setFieldError, formState } = useForm<AddValues>({
    ...FORM_MODES,
    resolver: yupResolver(addSchema) as unknown as Resolver<AddValues>,
    defaultValues: defaults,
  });
  const kind = useWatch({ control, name: 'kind' });
  const mode = useWatch({ control, name: 'mode' });
  const label = useWatch({ control, name: 'label' });
  const parent = useWatch({ control, name: 'parent' });
  const host = useWatch({ control, name: 'host' });

  useEffect(() => {
    if (open) {
      setError(null);
      reset(defaults);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onSubmit = async (v: AddValues) => {
    try {
      const r = await api.post<{ items: Domain[] }>('/domains', v);
      onSaved(r.items.map((d) => d.host));
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['host', 'label', 'parent', 'site', 'mode', 'redirectTo', 'notes'])) setError(errorMessage(err));
    }
  };
  const preview = kind === 'subdomain' ? (label && parent ? `${label.trim().toLowerCase()}.${parent}` : '') : cleanHost(host || '');

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="sm" fullWidth aria-labelledby="add-domain-title">
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="add-domain-title">Add a domain</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            <ToggleButtonGroup
              exclusive
              fullWidth
              color="primary"
              value={kind}
              onChange={(_e, v: AddValues['kind'] | null) => v && setValue('kind', v, { shouldValidate: false })}
              aria-label="What to add"
            >
              <ToggleButton value="domain">A new domain</ToggleButton>
              <ToggleButton value="subdomain">A subdomain</ToggleButton>
            </ToggleButtonGroup>
            {kind === 'domain' ? (
              <>
                <FormTextField control={control} name="host" label="Domain" required placeholder="example.com" autoFocus helperText="Without https:// — e.g. printfast.in" />
                <SwitchRow control={control} name="www" title="Also add www" description="Adds www.<domain> as a second entry that redirects to the domain (needs its own A record)." />
              </>
            ) : (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
                <FormTextField control={control} name="label" label="Subdomain" required placeholder="offers" autoFocus sx={{ flex: 1 }} />
                <Typography sx={{ pt: { sm: 2 }, display: { xs: 'none', sm: 'block' } }}>.</Typography>
                <FormTextField control={control} name="parent" label="Of domain" select required sx={{ flex: 1.3 }}>
                  {parents.map((p) => (
                    <MenuItem key={p} value={p}>
                      {p}
                    </MenuItem>
                  ))}
                </FormTextField>
              </Stack>
            )}
            {preview && (
              <Typography variant="body2" color="text.secondary">
                Adds <Box component="strong" sx={{ fontFamily: mono }}>{preview}</Box>
              </Typography>
            )}
            <FormTextField control={control} name="mode" label="What it does" select>
              <MenuItem value="serve">Shows a website</MenuItem>
              <MenuItem value="redirect">Redirects (301) to another address</MenuItem>
            </FormTextField>
            {mode === 'serve' ? (
              <FormTextField control={control} name="site" label="Website" select>
                <MenuItem value="main">Main website (print-fast.com)</MenuItem>
                <MenuItem value="shop">Shop website (shop.print-fast.com)</MenuItem>
              </FormTextField>
            ) : (
              <FormTextField control={control} name="redirectTo" label="Redirects to" required placeholder="https://print-fast.com" helperText="The path is kept: /about → https://print-fast.com/about" />
            )}
            <FormTextField control={control} name="notes" label="Notes" multiline minRows={2} />
            <Alert severity="info">
              After saving: add the A record shown in the list at the domain’s DNS host. The server agent writes the web-server config within a minute and issues the HTTPS certificate as soon as the A record points at this server.
            </Alert>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting}>
            Add
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function EditDomainDialog({ domain, onClose, onSaved }: { domain: Domain | null; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<EditValues>({
    ...FORM_MODES,
    resolver: yupResolver(editSchema) as unknown as Resolver<EditValues>,
    defaultValues: { site: 'main', mode: 'serve', redirectTo: '', notes: '' },
  });
  const mode = useWatch({ control, name: 'mode' });
  useEffect(() => {
    if (domain) {
      setError(null);
      reset({ site: domain.site, mode: domain.mode, redirectTo: domain.redirectTo, notes: domain.notes });
    }
  }, [domain, reset]);
  const onSubmit = async (v: EditValues) => {
    if (!domain) return;
    try {
      await api.put(`/domains/${domain.id}`, v);
      onSaved();
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['site', 'mode', 'redirectTo', 'notes'])) setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={!!domain} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="edit-domain-title">
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="edit-domain-title">Edit {domain?.host}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="mode" label="What it does" select>
              <MenuItem value="serve">Shows a website</MenuItem>
              <MenuItem value="redirect">Redirects (301) to another address</MenuItem>
            </FormTextField>
            {mode === 'serve' ? (
              <FormTextField control={control} name="site" label="Website" select>
                <MenuItem value="main">Main website (print-fast.com)</MenuItem>
                <MenuItem value="shop">Shop website (shop.print-fast.com)</MenuItem>
              </FormTextField>
            ) : (
              <FormTextField control={control} name="redirectTo" label="Redirects to" required placeholder="https://print-fast.com" />
            )}
            <FormTextField control={control} name="notes" label="Notes" multiline minRows={2} />
            <Typography variant="body2" color="text.secondary">
              The domain name itself cannot change: remove it and add the new one. Changes reach the web server within a minute.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting}>
            Save
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// DNS check
// ---------------------------------------------------------------------------
function CheckDialog({ target, onClose }: { target: { id?: string; host: string } | null; onClose: () => void }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (t: { id?: string; host: string }) => {
    setCheck(null);
    setError(null);
    try {
      const r = t.id ? await api.post<{ check: Check }>(`/domains/${t.id}/check`) : await api.post<{ check: Check }>('/domains/check', { host: t.host });
      setCheck(r.check);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    if (target) void run(target);
  }, [target, run]);

  return (
    <Dialog open={!!target} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="check-title">
      <DialogTitle id="check-title">DNS check · {target?.host}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{error}</Alert>}
        {!check && !error && (
          <Box sx={{ py: 6, textAlign: 'center' }}>
            <CircularProgress aria-label="Checking DNS" />
          </Box>
        )}
        {check && (
          <Stack spacing={3}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <Chip label={STATUS[check.status].label} color={STATUS[check.status].color} />
              <Typography variant="body2" color="text.secondary">
                {check.propagation.matching} of {check.propagation.total} resolvers point at {check.expected.ipv4 || '—'}
              </Typography>
            </Stack>
            <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
              <Table size="small" aria-label="Answers per DNS resolver">
                <TableHead>
                  <TableRow>
                    <TableCell>Resolver</TableCell>
                    <TableCell>A</TableCell>
                    <TableCell>AAAA</TableCell>
                    <TableCell>CNAME</TableCell>
                    <TableCell>Match</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {check.resolvers.map((r) => (
                    <TableRow key={r.resolver}>
                      <TableCell>{r.resolver}</TableCell>
                      <TableCell sx={{ fontFamily: mono }}>{r.a.join(', ') || '—'}</TableCell>
                      <TableCell sx={{ fontFamily: mono, wordBreak: 'break-all' }}>{r.aaaa.join(', ') || '—'}</TableCell>
                      <TableCell sx={{ fontFamily: mono }}>{r.cname.join(', ') || '—'}</TableCell>
                      <TableCell>{r.matches ? <CheckCircleIcon color="success" fontSize="small" aria-label="Matches" /> : <CancelIcon color="error" fontSize="small" aria-label="Does not match" />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <Ok ok={check.https.ok}>
              <Typography sx={{ fontWeight: 600 }}>HTTPS</Typography>
              <Typography variant="body2" color="text.secondary">
                {check.https.ok
                  ? `https://${check.host}/ answered ${check.https.status}${check.https.location ? ` → ${check.https.location}` : ''} in ${check.https.ms} ms with a valid certificate.`
                  : check.https.error || `Answered ${check.https.status}.`}
              </Typography>
            </Ok>
            <Divider />
            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Other records (read-only)
              </Typography>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary">
                    Name servers
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: mono }}>
                    {check.records.ns.join(', ') || '—'}
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary">
                    MX (mail)
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: mono }}>
                    {check.records.mx.map((m) => `${m.priority} ${m.exchange}`).join(', ') || '—'}
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="caption" color="text.secondary">
                    TXT
                  </Typography>
                  {check.records.txt.length ? (
                    check.records.txt.map((t) => (
                      <Typography key={t} variant="body2" sx={{ fontFamily: mono, wordBreak: 'break-all' }}>
                        {t}
                      </Typography>
                    ))
                  ) : (
                    <Typography variant="body2">—</Typography>
                  )}
                </Grid>
              </Grid>
            </Box>
            {check.mail && (
              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  E-mail sending domain ({check.mail.domain}, from Settings → Email)
                </Typography>
                <Stack spacing={1}>
                  <Ok ok={check.mail.spfOk}>
                    <Typography variant="body2">
                      <strong>SPF:</strong> {check.mail.spf || 'none found — mail from this domain may land in spam.'}
                      {check.mail.spf && !check.mail.spfOk && ' (should end in ~all or -all)'}
                    </Typography>
                  </Ok>
                  <Ok ok={check.mail.dmarcOk}>
                    <Typography variant="body2">
                      <strong>DMARC:</strong> {check.mail.dmarc || 'none found — add a _dmarc TXT record.'}
                    </Typography>
                  </Ok>
                </Stack>
              </Box>
            )}
            <Typography variant="caption" color="text.secondary">
              Checked {formatDateTime(check.checkedAt)}. DNS changes can take from minutes up to 48 hours to reach every resolver.
            </Typography>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={() => target && void run(target)} disabled={!check && !error}>
          Check again
        </Button>
        <Button onClick={onClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// DNS records: what to add by hand, and Cloudflare automation
// ---------------------------------------------------------------------------
const recordSchema = yup.object({
  type: yup.string().oneOf(['A', 'AAAA', 'CNAME', 'TXT', 'MX']).required(),
  name: yup.string().trim().max(253).defined(),
  content: yup.string().trim().required('Enter the value').max(2048),
  ttl: yup.number().typeError('Seconds').integer().min(1).max(86400).required(),
  proxied: yup.boolean().defined(),
  priority: yup.number().typeError('A number').integer().min(0).max(65535).required(),
});
type RecordValues = yup.InferType<typeof recordSchema>;

function CloudflareRecords({ domain, serverIp, onAlert }: { domain: Domain; serverIp: string; onAlert: (msg: string, sev?: 'error') => void }) {
  const [state, setState] = useState<{ zone: { name: string } | null; records: CfRecord[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [proxied, setProxied] = useState(false);
  const [del, setDel] = useState<CfRecord | null>(null);
  const form = useForm<RecordValues>({
    ...FORM_MODES,
    resolver: yupResolver(recordSchema) as unknown as Resolver<RecordValues>,
    defaultValues: { type: 'A', name: '@', content: serverIp, ttl: 3600, proxied: false, priority: 10 },
  });
  const type = useWatch({ control: form.control, name: 'type' });

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setState(await api.get(`/domains/${domain.id}/dns-records`));
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, [domain.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const writeA = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ results: Array<{ type: string; action: string; content: string }> }>(`/domains/${domain.id}/a-record`, { proxied });
      onAlert(r.results.map((x) => `${x.type} ${x.action} (${x.content})`).join(', ') || 'Nothing to change');
      void load();
    } catch (err) {
      onAlert(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  const add = async (v: RecordValues) => {
    try {
      await api.post(`/domains/${domain.id}/dns-records`, v);
      onAlert(`${v.type} record added`);
      form.reset({ ...v, content: '' });
      void load();
    } catch (err) {
      if (!applyServerErrors(err, form.setError, ['type', 'name', 'content', 'ttl', 'priority'])) onAlert(errorMessage(err), 'error');
    }
  };

  if (loadError) return <Alert severity="warning">{loadError}</Alert>;
  if (!state) return <CircularProgress size={20} aria-label="Loading Cloudflare records" />;
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Cloudflare zone {state.zone?.name} · records at or below {domain.host}:
      </Typography>
      <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
        <Table size="small" aria-label="Cloudflare DNS records">
          <TableHead>
            <TableRow>
              <TableCell>Type</TableCell>
              <TableCell>Name</TableCell>
              <TableCell>Content</TableCell>
              <TableCell>Proxy</TableCell>
              <TableCell align="right" />
            </TableRow>
          </TableHead>
          <TableBody>
            {state.records.map((r) => (
              <TableRow key={r.id}>
                <TableCell sx={{ fontWeight: 700 }}>{r.type}</TableCell>
                <TableCell sx={{ fontFamily: mono, wordBreak: 'break-all' }}>{r.name}</TableCell>
                <TableCell sx={{ fontFamily: mono, wordBreak: 'break-all' }}>
                  {r.priority != null && r.type === 'MX' ? `${r.priority} ` : ''}
                  {r.content}
                </TableCell>
                <TableCell>{r.proxied ? 'proxied' : 'DNS only'}</TableCell>
                <TableCell align="right">
                  <IconButton size="small" onClick={() => setDel(r)} aria-label={`Delete ${r.type} ${r.name}`}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
            {!state.records.length && (
              <TableRow>
                <TableCell colSpan={5} sx={{ color: 'text.secondary' }}>
                  No records yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Box>
        <FormControlLabel
          control={<Switch checked={proxied} onChange={(e) => setProxied(e.target.checked)} />}
          label={
            <Box>
              <Typography sx={{ fontWeight: 600 }}>Proxy the A record through Cloudflare (orange cloud)</Typography>
              <Typography variant="body2" color="text.secondary">
                Leave off: this server issues and renews the Let’s Encrypt certificate itself, which needs direct traffic.
              </Typography>
            </Box>
          }
          sx={{ alignItems: 'flex-start' }}
        />
        <Box sx={{ mt: 1 }}>
          <Button variant="contained" onClick={() => void writeA()} disabled={busy || !serverIp} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <CloudOutlinedIcon />}>
            Add / update A record → {serverIp || 'server IP'}
          </Button>
        </Box>
      </Box>

      <Divider />
      <Typography variant="subtitle2">Add a DNS record</Typography>
      <Box component="form" noValidate onSubmit={form.handleSubmit(add)}>
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 6, sm: 2 }}>
            <FormTextField control={form.control} name="type" label="Type" select fullWidth>
              {['A', 'AAAA', 'CNAME', 'TXT', 'MX'].map((t) => (
                <MenuItem key={t} value={t}>
                  {t}
                </MenuItem>
              ))}
            </FormTextField>
          </Grid>
          <Grid size={{ xs: 6, sm: 3 }}>
            <FormTextField control={form.control} name="name" label="Name" placeholder="@" fullWidth helperText={`@ = ${domain.host}`} />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <FormTextField control={form.control} name="content" label={type === 'TXT' ? 'Text' : type === 'CNAME' || type === 'MX' ? 'Points to (host)' : 'IP address'} fullWidth required />
          </Grid>
          <Grid size={{ xs: 6, sm: 1.5 }}>
            {type === 'MX' ? (
              <FormTextField control={form.control} name="priority" label="Priority" numeric fullWidth />
            ) : (
              <FormTextField control={form.control} name="ttl" label="TTL" numeric fullWidth />
            )}
          </Grid>
          <Grid size={{ xs: 6, sm: 1.5 }} sx={{ display: 'flex', alignItems: 'flex-start' }}>
            <Button type="submit" variant="outlined" disabled={form.formState.isSubmitting} sx={{ mt: 1 }} startIcon={<AddIcon />}>
              Add
            </Button>
          </Grid>
          {(type === 'A' || type === 'AAAA' || type === 'CNAME') && (
            <Grid size={{ xs: 12 }}>
              <SwitchRow control={form.control} name="proxied" title="Proxied (orange cloud)" />
            </Grid>
          )}
        </Grid>
      </Box>
      <ConfirmDialog
        open={!!del}
        title="Delete this DNS record?"
        message={del ? `${del.type} ${del.name} → ${del.content}. This changes live DNS.` : ''}
        confirmLabel="Delete"
        onClose={() => setDel(null)}
        onConfirm={async () => {
          if (!del) return;
          try {
            await api.del(`/domains/${domain.id}/dns-records/${del.id}`);
            onAlert('Record deleted');
            void load();
          } catch (err) {
            onAlert(errorMessage(err), 'error');
          }
          setDel(null);
        }}
      />
    </Stack>
  );
}

function DnsDialog({ domain, records, provider, cloudflare, serverIp, onClose }: { domain: Domain | null; records: DnsRecord[]; provider?: Provider; cloudflare: boolean; serverIp: string; onClose: () => void }) {
  const notify = useNotify();
  return (
    <Dialog open={!!domain} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="dns-title">
      <DialogTitle id="dns-title">DNS records · {domain?.host}</DialogTitle>
      <DialogContent dividers>
        {domain && (
          <Stack spacing={3}>
            <ProviderHint provider={provider} host={domain.host} records={records} />
            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Records this domain needs
              </Typography>
              <RecordsTable records={records} />
            </Box>
            {cloudflare && provider?.api === 'cloudflare' ? (
              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Manage in Cloudflare
                </Typography>
                <CloudflareRecords domain={domain} serverIp={serverIp} onAlert={(m, s) => notify(m, s)} />
              </Box>
            ) : provider?.api === 'cloudflare' ? (
              <Alert severity="info">This domain’s DNS is on Cloudflare: connect Cloudflare below to add and delete records from here.</Alert>
            ) : null}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} variant="contained">
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Certificates & renewal
// ---------------------------------------------------------------------------
const sslSchema = yup.object({
  renewWindowDays: yup.number().typeError('Days').integer().min(5, 'At least 5').max(60, 'At most 60').required(),
  checkEveryDays: yup.number().typeError('Days').integer().min(1, 'At least 1').max(7, 'At most 7').required(),
});
type SslValues = yup.InferType<typeof sslSchema>;

// eslint-disable-next-line react-refresh/only-export-components
export function CertificatesCard({ sync, onChange }: { sync: SyncStatus; onChange: (s: SyncStatus) => void }) {
  const notify = useNotify();
  const { on } = useFeatures();
  // Settings → Advanced → Domains → SSL: expiry columns, the Renew button and the scheduler are separate switches.
  const showExpiry = on('domains.ssl.expiry');
  const canRenew = on('domains.ssl.renew');
  const canSchedule = on('domains.ssl.schedule');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const form = useForm<SslValues>({
    ...FORM_MODES,
    resolver: yupResolver(sslSchema) as unknown as Resolver<SslValues>,
    defaultValues: { renewWindowDays: sync.ssl.renewWindowDays, checkEveryDays: sync.ssl.checkEveryDays },
  });
  const { reset } = form;
  useEffect(() => {
    reset({ renewWindowDays: sync.ssl.renewWindowDays, checkEveryDays: sync.ssl.checkEveryDays });
  }, [sync.ssl.renewWindowDays, sync.ssl.checkEveryDays, reset]);

  const save = async (v: SslValues) => {
    try {
      onChange(await api.put<SyncStatus>('/domains/ssl', v));
      notify('SSL renewal settings saved; the server applies them within a minute');
    } catch (err) {
      if (!applyServerErrors(err, form.setError, ['renewWindowDays', 'checkEveryDays'])) notify(errorMessage(err), 'error');
    }
  };
  const act = async (key: string, fn: () => Promise<SyncStatus>, done: string) => {
    setBusy(key);
    try {
      onChange(await fn());
      notify(done);
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };
  const certs = [...sync.certificates].sort((a, b) => (a.daysLeft ?? -1) - (b.daysLeft ?? -1));
  const next = sync.ssl.nextFullCheckAt === 'now' ? 'at the next agent run (within a minute)' : sync.ssl.nextFullCheckAt ? formatDateTime(sync.ssl.nextFullCheckAt) : 'at the agent’s first run';

  return (
    <SettingsSection
      id="certificates"
      title="SSL certificates"
      description={
        <>
          Every Let’s Encrypt certificate on the server — the built-in sites and the domains added here. They last 90 days; renewing well before expiry leaves time to fix a problem. The server agent runs a full SSL check every few days (below) and renews anything inside the renew window; anything with {sync.ssl.forceRenewDays} days or less left is force-renewed automatically at any time. Certbot’s own twice-daily timer stays on as a backup and uses the same renew window.
        </>
      }
    >
      <Stack spacing={2.5}>
        {canSchedule && (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}>
          <Typography variant="body2">
            <strong>Last SSL check:</strong> {sync.ssl.lastFullCheckAt ? formatDateTime(sync.ssl.lastFullCheckAt) : 'not yet'} · <strong>next:</strong> {next}
            {sync.ssl.forceRenew.length > 0 && ` · renewal queued: ${sync.ssl.forceRenew.join(', ')}`}
          </Typography>
          <Button
            variant="outlined"
            color="secondary"
            startIcon={busy === 'check' ? <CircularProgress size={14} /> : <RefreshIcon />}
            disabled={!!busy || !!sync.ssl.checkRequestedAt}
            onClick={() => void act('check', () => api.post<SyncStatus>('/domains/ssl/check'), 'SSL check requested: it runs within a minute')}
          >
            {sync.ssl.checkRequestedAt ? 'Check requested' : 'Check now'}
          </Button>
        </Stack>
        )}

        <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
          <Table size="small" aria-label="SSL certificates">
            <TableHead>
              <TableRow>
                <TableCell>Certificate</TableCell>
                <TableCell>Domains</TableCell>
                {showExpiry && <TableCell>Expires</TableCell>}
                {showExpiry && <TableCell>Days left</TableCell>}
                {canRenew && <TableCell align="right" />}
              </TableRow>
            </TableHead>
            <TableBody>
              {certs.map((c) => (
                <TableRow key={c.name}>
                  <TableCell sx={{ fontFamily: mono, fontSize: 13 }}>{c.name}</TableCell>
                  <TableCell sx={{ fontFamily: mono, fontSize: 13, wordBreak: 'break-all' }}>{c.domains.join(', ')}</TableCell>
                  {showExpiry && <TableCell>{c.expiresAt ? formatDate(c.expiresAt) : '—'}</TableCell>}
                  {showExpiry && (
                    <TableCell>
                      <Chip size="small" color={daysColor(c.daysLeft)} label={c.daysLeft === null ? 'unknown' : c.daysLeft < 0 ? 'expired' : `${c.daysLeft} days`} />
                    </TableCell>
                  )}
                  {canRenew && (
                  <TableCell align="right">
                    <Button size="small" startIcon={busy === c.name ? <CircularProgress size={12} /> : <AutorenewIcon />} disabled={!!busy || sync.ssl.forceRenew.includes(c.name)} onClick={() => setConfirm(c.name)}>
                      {sync.ssl.forceRenew.includes(c.name) ? 'Queued' : 'Renew now'}
                    </Button>
                  </TableCell>
                  )}
                </TableRow>
              ))}
              {!certs.length && (
                <TableRow>
                  <TableCell colSpan={5} sx={{ color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No certificate list yet — the server agent reports it after its first run.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>

        {canSchedule && (
        <Box component="form" noValidate onSubmit={form.handleSubmit(save)}>
          <Grid container spacing={2} sx={{ alignItems: 'flex-start' }}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={form.control} name="renewWindowDays" label="Renew this many days before expiry" numeric fullWidth helperText="5–60 days (default 30)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormTextField control={form.control} name="checkEveryDays" label="Run the SSL check every (days)" numeric fullWidth helperText="1–7 days (default 3)" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <Button type="submit" variant="contained" disabled={form.formState.isSubmitting || !form.formState.isDirty} sx={{ mt: 1 }}>
                Save renewal settings
              </Button>
            </Grid>
          </Grid>
        </Box>
        )}
        {sync.ssl.lastFullCheckOutput && (
          <Box component="details">
            <Typography component="summary" variant="body2" sx={{ cursor: 'pointer' }}>
              Output of the last SSL check
            </Typography>
            <Box component="pre" sx={{ fontFamily: mono, fontSize: 12, whiteSpace: 'pre-wrap', bgcolor: 'action.hover', p: 1.5, borderRadius: 1, maxHeight: 260, overflow: 'auto' }}>
              {sync.ssl.lastFullCheckOutput}
            </Box>
          </Box>
        )}
      </Stack>
      <ConfirmDialog
        open={!!confirm}
        title={`Renew ${confirm} now?`}
        message="The server agent force-renews it within a minute. Let’s Encrypt allows only 5 renewals of the same certificate per week, so use this when a certificate is close to expiry or broken."
        confirmLabel="Renew now"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const name = confirm;
          setConfirm(null);
          if (name) await act(name, () => api.post<SyncStatus>('/domains/ssl/renew', { certName: name }), `${name}: renewal queued`);
        }}
      />
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Cloudflare token
// ---------------------------------------------------------------------------
function CloudflareSection({ state, onChange }: { state: Loaded['cloudflare']; onChange: () => void }) {
  const notify = useNotify();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  const [zones, setZones] = useState<Array<{ id: string; name: string; status: string }> | null>(null);
  const tokenForm = useForm<{ token: string }>({ defaultValues: { token: '' } });

  const save = async (value: string, kind: 'save' | 'remove') => {
    setBusy(kind);
    try {
      await api.put('/domains/cloudflare/token', { token: value });
      notify(value ? 'Cloudflare connected' : 'Cloudflare disconnected');
      setToken('');
      tokenForm.reset({ token: '' });
      setZones(null);
      onChange();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy('test');
    try {
      const r = await api.post<{ zones: Array<{ id: string; name: string; status: string }> }>('/domains/cloudflare/test');
      setZones(r.zones);
      notify('Cloudflare connection works');
      onChange();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection
      id="cloudflare"
      title="Cloudflare (optional)"
      description={
        <>
          For domains whose DNS is hosted on Cloudflare, the CMS can add, update and delete DNS records for you. Create a token at Cloudflare → My Profile → API Tokens with the <strong>Zone · DNS · Edit</strong> and <strong>Zone · Zone · Read</strong> permissions. It is stored encrypted. print-fast.com’s DNS is at Fastmail, which has no such API: its records are added by hand.
        </>
      }
    >
      <Stack spacing={2}>
        {state.connected && (
          <Alert severity="success">
            Connected (token {state.tokenHint}){state.verifiedAt ? `, last verified ${formatDateTime(state.verifiedAt)}` : ''}.
          </Alert>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <PasswordField control={tokenForm.control} name="token" label={state.connected ? 'Replace API token' : 'API token'} autoComplete="off" onChange={(e) => setToken(e.target.value)} sx={{ flex: 1 }} />
          <Button variant="contained" onClick={() => void save(token.trim(), 'save')} disabled={!token.trim() || !!busy} startIcon={busy === 'save' ? <CircularProgress size={14} color="inherit" /> : undefined}>
            Verify & save
          </Button>
        </Stack>
        {state.connected && (
          <Stack direction="row" spacing={1.5}>
            <Button variant="outlined" color="secondary" onClick={() => void test()} disabled={!!busy} startIcon={busy === 'test' ? <CircularProgress size={14} /> : undefined}>
              Test & list zones
            </Button>
            <Button color="inherit" onClick={() => void save('', 'remove')} disabled={!!busy}>
              Disconnect
            </Button>
          </Stack>
        )}
        {zones && (
          <Box>
            <Typography variant="body2" color="text.secondary" gutterBottom>
              Zones this token can manage:
            </Typography>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              {zones.map((z) => (
                <Chip key={z.id} label={`${z.name} · ${z.status}`} size="small" variant="outlined" />
              ))}
              {!zones.length && <Typography variant="body2">None.</Typography>}
            </Stack>
          </Box>
        )}
      </Stack>
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
function ServerStatus({ result, applying, agentStale }: { result?: HostResult; applying: boolean; agentStale: boolean }) {
  if (applying && !agentStale) return <Chip size="small" icon={<CircularProgress size={10} />} label="Applying…" variant="outlined" />;
  if (!result) return <Chip size="small" label={agentStale ? 'Agent not running' : 'Waiting for agent'} variant="outlined" />;
  const nginx = result.nginx === 'error' ? <Chip size="small" color="error" label="Nginx error" /> : result.nginx === 'pending' ? <Chip size="small" label="Nginx pending" variant="outlined" /> : <Chip size="small" color="success" variant="outlined" label="Nginx ✓" />;
  const ssl = SSL_CHIP[result.ssl];
  return (
    <Tooltip title={result.message || ''} disableHoverListener={!result.message}>
      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        {nginx}
        <Chip size="small" color={ssl.color} icon={result.ssl === 'active' ? <LockOutlinedIcon /> : undefined} label={ssl.label} />
      </Stack>
    </Tooltip>
  );
}

export default function DomainsTab() {
  const notify = useNotify();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Domain | null>(null);
  const [checking, setChecking] = useState<{ id?: string; host: string } | null>(null);
  const [dnsFor, setDnsFor] = useState<Domain | null>(null);
  const [remove, setRemove] = useState<Domain | null>(null);
  const [quick, setQuick] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api.get<Loaded>('/domains'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // The agent reports every minute: keep the status fresh while this tab is open.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return;
      api
        .get<SyncStatus>('/domains/status')
        .then((sync) => setData((d) => (d ? { ...d, sync } : d)))
        .catch(() => undefined);
    }, 20_000);
    return () => clearInterval(t);
  }, []);

  if (error && !data) return <Alert severity="error">{error}</Alert>;
  if (!data) return <LoadingScreen />;

  const { sync } = data;
  const applying = sync.agent.appliedGeneration !== null && sync.agent.appliedGeneration < data.generation;
  const resultFor = (host: string) => sync.results.find((r) => r.host === host);

  return (
    <Stack spacing={3}>
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Grid container spacing={3} sx={{ alignItems: 'center' }}>
            <Grid size={{ xs: 12, md: 5 }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <DnsOutlinedIcon color="primary" sx={{ fontSize: 36 }} aria-hidden />
                <Box>
                  <Typography variant="overline" color="text.secondary">
                    Point domains at this server (A record)
                  </Typography>
                  <Typography variant="h5" sx={{ fontFamily: mono, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    {data.server.ipv4 || 'unknown'}
                    {data.server.ipv4 && <CopyButton value={data.server.ipv4} label="IP address" />}
                  </Typography>
                  {data.server.ipv6 && (
                    <Typography variant="body2" sx={{ fontFamily: mono }}>
                      IPv6 {data.server.ipv6} <CopyButton value={data.server.ipv6} label="IPv6 address" />
                    </Typography>
                  )}
                  <Typography variant="caption" color="text.secondary">
                    {data.server.source === 'env' ? 'Set on the server (CMS_SERVER_IPV4).' : data.server.source === 'dns' ? 'Read from print-fast.com’s own A record. Set CMS_SERVER_IPV4 to pin it.' : 'Set CMS_SERVER_IPV4 on the server.'}
                  </Typography>
                </Box>
              </Stack>
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              {sync.agent.stale || !sync.agent.configured ? (
                <Alert severity="warning">
                  <AlertTitle>Server agent not running</AlertTitle>
                  {sync.agent.message || 'The server agent is not running — it is installed by the next deploy.'}
                  {sync.agent.lastReportAt && ` Last report ${timeAgo(sync.agent.lastReportAt)}.`}
                </Alert>
              ) : (
                <Alert severity={sync.agent.nginxOk === false || sync.agent.error ? 'warning' : 'success'}>
                  <AlertTitle>Server agent running · last synced {timeAgo(sync.agent.lastReportAt)}</AlertTitle>
                  Domains added here get their web-server config within a minute and an HTTPS certificate as soon as their A record points at this server.
                  {sync.agent.error && (
                    <Box component="pre" sx={{ m: 0, mt: 1, whiteSpace: 'pre-wrap', fontFamily: mono, fontSize: 12 }}>
                      {sync.agent.error}
                    </Box>
                  )}
                </Alert>
              )}
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
            <Box>
              <Typography variant="h6" component="h2">
                Custom domains
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Extra domains and subdomains that show the main or shop website, or redirect. Canonical links and sitemaps keep using print-fast.com and shop.print-fast.com.
              </Typography>
            </Box>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)} sx={{ flexShrink: 0 }}>
              Add domain
            </Button>
          </Stack>
          <TableContainer>
            <Table size="small" aria-label="Custom domains">
              <TableHead>
                <TableRow>
                  <TableCell>Domain</TableCell>
                  <TableCell>Does</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>A record</TableCell>
                  <TableCell>Server</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.items.map((d) => {
                  const rec = data.records[d.id]?.[0];
                  return (
                    <TableRow key={d.id} hover>
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                          <Typography sx={{ fontWeight: 600, fontFamily: mono, fontSize: 14 }}>{d.host}</Typography>
                          <Chip size="small" variant="outlined" label={d.kind === 'subdomain' ? 'subdomain' : 'domain'} />
                        </Box>
                        {d.notes && (
                          <Typography variant="caption" color="text.secondary">
                            {d.notes}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label={d.mode === 'redirect' ? `301 → ${d.redirectTo.replace(/^https?:\/\//, '')}` : SITE_LABEL[d.site]} variant={d.mode === 'redirect' ? 'outlined' : 'filled'} />
                      </TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, fontFamily: mono, fontSize: 13 }}>
                        {rec ? (
                          <>
                            A {rec.name} → {rec.value} <CopyButton value={rec.value} label="IP address" />
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>
                        <ServerStatus result={resultFor(d.host)} applying={applying} agentStale={sync.agent.stale} />
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title="Check DNS & HTTPS">
                          <IconButton size="small" onClick={() => setChecking({ id: d.id, host: d.host })} aria-label={`Check DNS of ${d.host}`}>
                            <NetworkCheckIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="DNS records">
                          <IconButton size="small" onClick={() => setDnsFor(d)} aria-label={`DNS records of ${d.host}`}>
                            <DnsOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <IconButton size="small" onClick={() => setEditing(d)} aria-label={`Edit ${d.host}`}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" onClick={() => setRemove(d)} aria-label={`Remove ${d.host}`}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!data.items.length && (
                  <TableRow>
                    <TableCell colSpan={5} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
                      No custom domains yet. Add a domain (e.g. printfast.in) or a subdomain (e.g. offers.print-fast.com).
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Divider sx={{ my: 2.5 }} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size="small" label="Check any domain" placeholder="new-domain.com" value={quick} onChange={(e) => setQuick(e.target.value)} sx={{ flex: 1, maxWidth: 420 }} />
            <Button variant="outlined" color="secondary" disabled={!quick.trim()} onClick={() => setChecking({ host: cleanHost(quick) })}>
              Check
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Typography variant="h6" component="h2">
            Built-in domains (deploy-managed)
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Defined in <code>deploy/apps.json</code>; their web-server config and certificates are set up at every deploy. Read-only here.
          </Typography>
          <TableContainer>
            <Table size="small" aria-label="Built-in domains">
              <TableHead>
                <TableRow>
                  <TableCell>Domain</TableCell>
                  <TableCell>App</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>A record</TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {data.builtIns.map((b) => {
                  const rec = data.builtInRecords[b.host]?.[0];
                  return (
                    <TableRow key={b.host}>
                      <TableCell sx={{ fontFamily: mono, fontSize: 14 }}>{b.host}</TableCell>
                      <TableCell>
                        <Typography variant="body2">{b.title}</Typography>
                      </TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, fontFamily: mono, fontSize: 13 }}>{rec ? `A ${rec.name} → ${rec.value}` : '—'}</TableCell>
                      <TableCell align="right">
                        <Tooltip title="Check DNS & HTTPS">
                          <IconButton size="small" onClick={() => setChecking({ host: b.host })} aria-label={`Check DNS of ${b.host}`}>
                            <NetworkCheckIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <CertificatesCard sync={sync} onChange={(s) => setData((d) => (d ? { ...d, sync: s } : d))} />

      <CloudflareSection state={data.cloudflare} onChange={() => void load()} />

      <AddDomainDialog
        open={adding}
        parents={data.parents}
        onClose={() => setAdding(false)}
        onSaved={(hosts) => {
          setAdding(false);
          notify(`Added ${hosts.join(' and ')}. Now add the A record at the DNS host.`);
          void load();
        }}
      />
      <EditDomainDialog
        domain={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          notify('Domain saved');
          void load();
        }}
      />
      <CheckDialog target={checking} onClose={() => setChecking(null)} />
      <DnsDialog
        domain={dnsFor}
        records={dnsFor ? (data.records[dnsFor.id] ?? []) : []}
        provider={dnsFor ? data.providers[apexOf(dnsFor.host)] : undefined}
        cloudflare={data.cloudflare.connected}
        serverIp={data.server.ipv4}
        onClose={() => setDnsFor(null)}
      />
      <ConfirmDialog
        open={!!remove}
        title={`Remove ${remove?.host}?`}
        message="Within a minute the server removes its web-server config and certificate, and the domain stops answering. DNS records are not changed."
        confirmLabel="Remove"
        onClose={() => setRemove(null)}
        onConfirm={async () => {
          if (!remove) return;
          try {
            await api.del(`/domains/${remove.id}`);
            notify('Domain removed');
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
