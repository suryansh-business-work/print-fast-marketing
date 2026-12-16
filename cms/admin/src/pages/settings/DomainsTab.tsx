import { useCallback, useEffect, useState } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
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
import StarIcon from '@mui/icons-material/Star';
import CloudOutlinedIcon from '@mui/icons-material/CloudOutlined';
import FormTextField from '../../components/FormTextField';
import PasswordField from '../../components/PasswordField';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { formatDateTime } from '../../utils/format';
import { SettingsSection, SwitchRow } from './seo/parts';

// Server: cms/server/src/lib/domains.ts, routes/domains.ts.
type DomainSite = 'main' | 'shop' | 'blog' | 'redirect';
interface Domain {
  id: string;
  host: string;
  site: DomainSite;
  redirectTo: string;
  primary: boolean;
  notes: string;
  zoneId: string;
}
interface DnsRecord {
  type: string;
  name: string;
  host: string;
  value: string;
  ttl: number;
}
interface Loaded {
  items: Domain[];
  cloudflare: { connected: boolean; verifiedAt: string | null; tokenHint: string };
  server: { ipv4: string; ipv6: string; source: 'env' | 'dns' | 'none' };
  records: Record<string, DnsRecord[]>;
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
}

const SITE_LABEL: Record<DomainSite, string> = { main: 'Main website', shop: 'Shop website', blog: 'Blog', redirect: 'Redirect' };
const STATUS: Record<Check['status'], { label: string; color: 'success' | 'warning' | 'error' | 'default' }> = {
  ok: { label: 'Pointing here', color: 'success' },
  propagating: { label: 'Propagating', color: 'warning' },
  mismatch: { label: 'Points elsewhere', color: 'error' },
  missing: { label: 'No A record', color: 'error' },
  unknown: { label: 'Server IP unknown', color: 'default' },
};
const mono = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace';

const schema = yup.object({
  host: yup
    .string()
    .trim()
    .lowercase()
    .required('Enter a domain, like print-fast.com')
    .transform((v: string) => (v ? v.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/\.$/, '') : v))
    .matches(/^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i, 'Enter a domain name like shop.print-fast.com'),
  site: yup.string().oneOf(['main', 'shop', 'blog', 'redirect']).required() as yup.Schema<DomainSite>,
  redirectTo: yup
    .string()
    .trim()
    .max(500)
    .defined()
    .when('site', { is: 'redirect', then: (s) => s.required('Enter where this domain redirects').matches(/^https?:\/\/\S+$/i, 'Use a full https:// address') }),
  primary: yup.boolean().defined(),
  notes: yup.string().trim().max(500).defined(),
});
type Values = yup.InferType<typeof schema>;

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

function DomainDialog({ open, initial, onClose, onSaved }: { open: boolean; initial: Domain | null; onClose: () => void; onSaved: () => void }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
    defaultValues: { host: '', site: 'main', redirectTo: '', primary: false, notes: '' },
  });
  const site = useWatch({ control, name: 'site' });

  useEffect(() => {
    if (open) {
      setError(null);
      reset(initial ? { host: initial.host, site: initial.site, redirectTo: initial.redirectTo, primary: initial.primary, notes: initial.notes } : { host: '', site: 'main', redirectTo: '', primary: false, notes: '' });
    }
  }, [open, initial, reset]);

  const onSubmit = async (v: Values) => {
    try {
      if (initial) await api.put(`/domains/${initial.id}`, v);
      else await api.post('/domains', v);
      onSaved();
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['host', 'site', 'redirectTo', 'notes'])) setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="sm" fullWidth aria-labelledby="domain-dialog-title">
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle id="domain-dialog-title">{initial ? 'Edit domain' : 'Add a domain'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="host" label="Domain" required placeholder="shop.print-fast.com" autoFocus />
            <FormTextField control={control} name="site" label="Serves" select>
              {(Object.keys(SITE_LABEL) as DomainSite[]).map((s) => (
                <MenuItem key={s} value={s}>
                  {SITE_LABEL[s]}
                </MenuItem>
              ))}
            </FormTextField>
            {site === 'redirect' && <FormTextField control={control} name="redirectTo" label="Redirects to" required placeholder="https://print-fast.com" />}
            <SwitchRow control={control} name="primary" title="Primary domain" description="The main address of this website (one per website)." />
            <FormTextField control={control} name="notes" label="Notes" multiline minRows={2} />
            {!initial && (
              <Alert severity="info">
                Listing a domain here does not make the website answer on it. A new domain also needs an entry in <code>deploy/apps.json</code> (web server + HTTPS certificate) at the next deploy.
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting}>
            {initial ? 'Update' : 'Add domain'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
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

function CheckDialog({ domain, onClose }: { domain: Domain | null; onClose: () => void }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (d: Domain) => {
    setCheck(null);
    setError(null);
    try {
      setCheck((await api.post<{ check: Check }>(`/domains/${d.id}/check`)).check);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    if (domain) void run(domain);
  }, [domain, run]);

  return (
    <Dialog open={!!domain} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="check-title">
      <DialogTitle id="check-title">DNS check · {domain?.host}</DialogTitle>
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
        <Button onClick={() => domain && void run(domain)} disabled={!check && !error}>
          Check again
        </Button>
        <Button onClick={onClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ARecordDialog({ domain, records, cloudflare, onClose }: { domain: Domain | null; records: DnsRecord[]; cloudflare: boolean; onClose: () => void }) {
  const notify = useNotify();
  const [proxied, setProxied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cf, setCf] = useState<{ zone: { name: string } | null; records: CfRecord[] } | null>(null);
  const [cfError, setCfError] = useState<string | null>(null);

  const loadCf = useCallback(async (d: Domain) => {
    setCf(null);
    setCfError(null);
    try {
      setCf(await api.get(`/domains/${d.id}/cloudflare`));
    } catch (err) {
      setCfError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    if (domain && cloudflare) void loadCf(domain);
  }, [domain, cloudflare, loadCf]);

  const write = async () => {
    if (!domain) return;
    setBusy(true);
    try {
      const r = await api.post<{ results: Array<{ type: string; action: string; content: string }>; zone: { name: string } }>(`/domains/${domain.id}/a-record`, { proxied });
      notify(r.results.map((x) => `${x.type} ${x.action} (${x.content})`).join(', ') || 'Nothing to change');
      void loadCf(domain);
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!domain} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="arecord-title">
      <DialogTitle id="arecord-title">A record · {domain?.host}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3}>
          <Box>
            <Typography variant="subtitle2" gutterBottom>
              Add this at your DNS provider
            </Typography>
            <RecordsTable records={records} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              “@” means the domain itself. Remove any other A, AAAA or CNAME record with the same name first.
            </Typography>
          </Box>
          {cloudflare ? (
            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Or let the CMS write it in Cloudflare
              </Typography>
              {cfError && <Alert severity="warning">{cfError}</Alert>}
              {cf && !cf.zone && <Alert severity="warning">No Cloudflare zone this token can see covers {domain?.host}.</Alert>}
              {cf?.zone && (
                <Stack spacing={1.5}>
                  <Typography variant="body2" color="text.secondary">
                    Zone {cf.zone.name} · current records for {domain?.host}:
                  </Typography>
                  {cf.records.length ? (
                    cf.records.map((r) => (
                      <Typography key={r.id} variant="body2" sx={{ fontFamily: mono }}>
                        {r.type} {r.name} → {r.content} {r.proxied ? '(proxied)' : ''}
                      </Typography>
                    ))
                  ) : (
                    <Typography variant="body2">None yet.</Typography>
                  )}
                  <FormControlLabel
                    control={<Switch checked={proxied} onChange={(e) => setProxied(e.target.checked)} />}
                    label={
                      <Box>
                        <Typography sx={{ fontWeight: 600 }}>Proxy through Cloudflare (orange cloud)</Typography>
                        <Typography variant="body2" color="text.secondary">
                          Leave off unless the server is set up for it: the server's Let's Encrypt renewal and visitor IPs depend on direct traffic.
                        </Typography>
                      </Box>
                    }
                    sx={{ alignItems: 'flex-start' }}
                  />
                  <Box>
                    <Button variant="contained" onClick={() => void write()} disabled={busy || !records.length} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <CloudOutlinedIcon />}>
                      Create / update A record in Cloudflare
                    </Button>
                  </Box>
                </Stack>
              )}
              {!cf && !cfError && <CircularProgress size={20} aria-label="Loading Cloudflare records" />}
            </Box>
          ) : (
            <Alert severity="info">Connect Cloudflare below to add the record from here in one click.</Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} variant="contained">
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}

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
          With a Cloudflare API token the CMS can create and update A records for you. Create one at Cloudflare → My Profile → API Tokens with the <strong>Zone · DNS · Edit</strong> and <strong>Zone · Zone · Read</strong> permissions. It is stored encrypted.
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
          <PasswordField
            control={tokenForm.control}
            name="token"
            label={state.connected ? 'Replace API token' : 'API token'}
            autoComplete="off"
            onChange={(e) => setToken(e.target.value)}
            sx={{ flex: 1 }}
          />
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

export default function DomainsTab() {
  const notify = useNotify();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; item: Domain | null }>({ open: false, item: null });
  const [checking, setChecking] = useState<Domain | null>(null);
  const [aRecord, setARecord] = useState<Domain | null>(null);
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

  if (error && !data) return <Alert severity="error">{error}</Alert>;
  if (!data) return <LoadingScreen />;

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
                    Point domains at this server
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
              <Alert severity="info">
                DNS only sends visitors to this server. A brand-new domain also needs an entry in <code>deploy/apps.json</code>, which creates its web-server config and HTTPS certificate at the next deploy. The CMS never edits the web server itself.
              </Alert>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
            <Typography variant="h6" component="h2">
              Domains
            </Typography>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, item: null })}>
              Add domain
            </Button>
          </Stack>
          <TableContainer>
            <Table size="small" aria-label="Domains">
              <TableHead>
                <TableRow>
                  <TableCell>Domain</TableCell>
                  <TableCell>Serves</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>A record</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.items.map((d) => {
                  const rec = data.records[d.id]?.[0];
                  return (
                    <TableRow key={d.id} hover>
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                          <Typography sx={{ fontWeight: 600, fontFamily: mono, fontSize: 14 }}>{d.host}</Typography>
                          {d.primary && (
                            <Tooltip title="Primary domain">
                              <StarIcon sx={{ fontSize: 16, color: 'warning.main' }} aria-label="Primary" />
                            </Tooltip>
                          )}
                        </Box>
                        {d.notes && (
                          <Typography variant="caption" color="text.secondary">
                            {d.notes}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label={d.site === 'redirect' ? `Redirect → ${d.redirectTo.replace(/^https?:\/\//, '')}` : SITE_LABEL[d.site]} variant={d.site === 'redirect' ? 'outlined' : 'filled'} />
                      </TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, fontFamily: mono, fontSize: 13 }}>{rec ? `A ${rec.name} → ${rec.value}` : '—'}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title="Check DNS & HTTPS">
                          <IconButton size="small" onClick={() => setChecking(d)} aria-label={`Check DNS of ${d.host}`}>
                            <NetworkCheckIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="A record">
                          <IconButton size="small" onClick={() => setARecord(d)} aria-label={`A record of ${d.host}`}>
                            <DnsOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <IconButton size="small" onClick={() => setDialog({ open: true, item: d })} aria-label={`Edit ${d.host}`}>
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
                    <TableCell colSpan={4} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
                      No domains listed.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Divider sx={{ my: 2.5 }} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size="small" label="Check any domain" placeholder="new-domain.com" value={quick} onChange={(e) => setQuick(e.target.value)} sx={{ flex: 1, maxWidth: 420 }} />
            <Button
              variant="outlined"
              color="secondary"
              disabled={!quick.trim()}
              onClick={() => setChecking({ id: '', host: quick.trim().toLowerCase(), site: 'main', redirectTo: '', primary: false, notes: '', zoneId: '' })}
            >
              Check
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <CloudflareSection state={data.cloudflare} onChange={() => void load()} />

      <DomainDialog
        open={dialog.open}
        initial={dialog.item}
        onClose={() => setDialog({ open: false, item: null })}
        onSaved={() => {
          setDialog({ open: false, item: null });
          notify('Domain saved');
          void load();
        }}
      />
      {checking?.id ? <CheckDialog domain={checking} onClose={() => setChecking(null)} /> : <QuickCheckDialog host={checking?.host ?? null} onClose={() => setChecking(null)} />}
      <ARecordDialog domain={aRecord} records={aRecord ? data.records[aRecord.id] ?? [] : []} cloudflare={data.cloudflare.connected} onClose={() => setARecord(null)} />
      <ConfirmDialog
        open={!!remove}
        title="Remove this domain from the list?"
        message="Only the entry here is removed. DNS records and the web server are not changed."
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

/** "Check any domain": an unlisted host (POST /domains/check). */
function QuickCheckDialog({ host, onClose }: { host: string | null; onClose: () => void }) {
  const [result, setResult] = useState<{ check: Check; records: DnsRecord[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!host) return;
    setResult(null);
    setError(null);
    api
      .post<{ check: Check; records: DnsRecord[] }>('/domains/check', { host })
      .then(setResult)
      .catch((err) => setError(errorMessage(err)));
  }, [host]);
  return (
    <Dialog open={!!host} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="quick-check-title">
      <DialogTitle id="quick-check-title">DNS check · {host}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{error}</Alert>}
        {!result && !error && (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <CircularProgress aria-label="Checking" />
          </Box>
        )}
        {result && (
          <Stack spacing={2}>
            <Chip label={STATUS[result.check.status].label} color={STATUS[result.check.status].color} sx={{ alignSelf: 'flex-start' }} />
            {result.check.resolvers.map((r) => (
              <Typography key={r.resolver} variant="body2">
                <strong>{r.resolver}:</strong> <Box component="span" sx={{ fontFamily: mono }}>{r.a.join(', ') || 'no A record'}</Box>
              </Typography>
            ))}
            <Typography variant="body2">
              <strong>HTTPS:</strong> {result.check.https.ok ? `answered ${result.check.https.status}` : result.check.https.error || 'not reachable'}
            </Typography>
            <Typography variant="subtitle2">Records to add</Typography>
            <RecordsTable records={result.records} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
