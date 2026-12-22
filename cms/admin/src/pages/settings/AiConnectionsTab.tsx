import { useCallback, useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import AddIcon from '@mui/icons-material/Add';
import FormTextField from '../../components/FormTextField';
import AccessPicker from '../../components/AccessPicker';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import type { AccessGroup, AccessPreset, ConnectionsData, McpGrant } from '../../types';
import { formatDate, timeAgo } from '../../utils/format';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { brand } from '../../theme';

const EXPIRY = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 365, label: '1 year' },
  { value: 0, label: 'Never expires' },
];

interface TokenValues {
  name: string;
  days: number;
}

const tokenSchema: yup.ObjectSchema<TokenValues> = yup.object({
  name: yup.string().trim().required('Give the token a name').max(80, 'Keep the name under 80 characters'),
  days: yup.number().oneOf([7, 30, 90, 365, 0], 'Pick an expiry').required(),
});

function useCopy() {
  const notify = useNotify();
  return async (text: string, what = 'Copied to clipboard') => {
    try {
      await navigator.clipboard.writeText(text);
      notify(what);
    } catch {
      notify('Could not access the clipboard. Select the text and copy it.', 'error');
    }
  };
}

function CopyField({ label, value, monospace }: { label: string; value: string; monospace?: boolean }) {
  const copy = useCopy();
  return (
    <TextField
      label={label}
      value={value}
      fullWidth
      onFocus={(e) => e.target.select()}
      slotProps={{
        input: {
          readOnly: true,
          endAdornment: (
            <InputAdornment position="end">
              <Tooltip title="Copy">
                <IconButton edge="end" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy(value)}>
                  <ContentCopyOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </InputAdornment>
          ),
        },
        htmlInput: { style: monospace ? { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 14 } : undefined },
      }}
    />
  );
}

interface AccessCatalog {
  groups: AccessGroup[];
  presets: AccessPreset[];
}

/** "Full access" or "12 of 31 actions". */
function AccessChip({ grant, total }: { grant: McpGrant; total: number }) {
  return (
    <Typography variant="caption" sx={{ display: 'block', color: grant.access ? '#7a4100' : 'text.secondary' }}>
      {grant.access ? `Limited: ${grant.access.length} of ${total} actions` : 'Full access'}
    </Typography>
  );
}

function EditAccessDialog({ grant, catalog, onClose, onSaved }: { grant: McpGrant | null; catalog: AccessCatalog; onClose: () => void; onSaved: () => void }) {
  const notify = useNotify();
  const [access, setAccess] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setAccess(grant?.access ?? null), [grant]);
  const save = async () => {
    if (!grant) return;
    setSaving(true);
    try {
      await api.patch(`/connections/${grant.id}`, { access });
      notify('Access updated');
      onSaved();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!grant} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>What can {grant?.name} do?</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 1 }}>
          <AccessPicker value={access} onChange={setAccess} groups={catalog.groups} presets={catalog.presets} />
          <Alert severity="info" sx={{ mt: 2 }}>Takes effect on the app's next request. Actions that are switched off are no longer offered to it at all.</Alert>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={saving}>Save access</Button>
      </DialogActions>
    </Dialog>
  );
}

function NewTokenDialog({ open, onClose, onCreated, catalog }: { open: boolean; onClose: () => void; onCreated: (token: string, item: McpGrant) => void; catalog: AccessCatalog }) {
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<string[] | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<TokenValues>({
    ...FORM_MODES,
    resolver: yupResolver(tokenSchema),
    defaultValues: { name: '', days: 90 },
  });

  useEffect(() => {
    if (open) {
      setError(null);
      setAccess(null);
      reset({ name: '', days: 90 });
    }
  }, [open, reset]);

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const res = await api.post<{ token: string; item: McpGrant }>('/connections/tokens', { name: v.name.trim(), days: v.days || null, access });
      onCreated(res.token, res.item);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['name', 'days'])) setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <Box component="form" noValidate onSubmit={submit}>
        <DialogTitle>New personal token</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="name" label="Name" required autoFocus counter={80} placeholder="e.g. Cursor on my laptop" helperText="So you can recognise it later" />
            <Controller
              control={control}
              name="days"
              render={({ field, fieldState }) => (
                <TextField select fullWidth label="Expires after" {...field} onChange={(e) => field.onChange(Number(e.target.value))} error={!!fieldState.error} helperText={fieldState.error?.message}>
                  {EXPIRY.map((o) => (
                    <MenuItem key={o.value} value={o.value}>
                      {o.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>What may it do?</Typography>
              <AccessPicker value={access} onChange={setAccess} groups={catalog.groups} presets={catalog.presets} />
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Create token
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export default function AiConnectionsTab() {
  const notify = useNotify();
  const [data, setData] = useState<ConnectionsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [created, setCreated] = useState<{ token: string; item: McpGrant } | null>(null);
  const [toRevoke, setToRevoke] = useState<McpGrant | null>(null);
  const [toEdit, setToEdit] = useState<McpGrant | null>(null);
  const copy = useCopy();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<ConnectionsData>('/connections'));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async () => {
    if (!toRevoke) return;
    try {
      await api.del(`/connections/${toRevoke.id}`);
      notify(toRevoke.kind === 'oauth' ? `${toRevoke.name} disconnected` : `Token “${toRevoke.name}” revoked`);
      setToRevoke(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const apps = data?.items.filter((i) => i.kind === 'oauth') ?? [];
  const tokens = data?.items.filter((i) => i.kind === 'token') ?? [];
  const mcpUrl = data?.mcpUrl ?? '';
  const catalog: AccessCatalog = { groups: data?.accessGroups ?? [], presets: data?.accessPresets ?? [] };
  const noPerms = data && !data.permissions.some((p) => p === 'blogs' || p === 'pages' || p === 'forms');

  return (
    <Stack spacing={3} sx={{ maxWidth: 960 }}>
      {error && <Alert severity="error">{error}</Alert>}

      <Card>
        <CardContent sx={{ p: { xs: 2.5, sm: 3 } }}>
          <Typography variant="h6" component="h2">
            Connect an AI assistant
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5, mb: 2.5 }}>
            Let AI apps such as Claude or ChatGPT write posts and pages, and upload images straight from the chat, through MCP. They act as you, with your permissions, and you can limit each app to exact actions.
          </Typography>
          {loading && !data ? <LinearProgress /> : <CopyField label="MCP server URL" value={mcpUrl} monospace />}
          {noPerms && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Your account has no blog, page or form permissions, so there is nothing to share with an AI app yet.
            </Alert>
          )}
          <Typography variant="subtitle1" component="h3" sx={{ mt: 3, mb: 1 }}>
            How to connect
          </Typography>
          <Box component="ol" sx={{ pl: 2.5, m: 0, display: 'grid', gap: 1, '& li::marker': { fontWeight: 700 } }}>
            <li>
              <Typography>
                <strong>Claude:</strong> open Settings → Connectors → <em>Add custom connector</em>, paste the URL above, then sign in here and choose{' '}
                <strong>Allow</strong>.
              </Typography>
            </li>
            <li>
              <Typography>
                <strong>ChatGPT and other apps with remote MCP and OAuth:</strong> add a new MCP server or connector with the same URL, then sign in and approve.
              </Typography>
            </li>
            <li>
              <Typography>
                <strong>Apps without OAuth</strong> (scripts, some code editors): create a personal token below and send it as the header{' '}
                <Box component="code" sx={{ px: 0.75, py: 0.25, borderRadius: 1, bgcolor: brand.ink50, border: `1px solid ${brand.ink100}`, fontSize: 13, wordBreak: 'break-all' }}>
                  Authorization: Bearer &lt;token&gt;
                </Box>
                .
              </Typography>
            </li>
          </Box>
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: { xs: 2.5, sm: 3 }, '&:last-child': { pb: { xs: 2.5, sm: 3 } } }}>
          <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
            Connected apps
          </Typography>
          {!loading && apps.length === 0 ? (
            <Typography color="text.secondary">No AI apps are connected to your account.</Typography>
          ) : (
            <TableContainer tabIndex={0} role="region" aria-label="Connected apps">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>App</TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Connected</TableCell>
                    <TableCell>Last used</TableCell>
                    <TableCell align="right">
                      <Box component="span" sx={visuallyHidden}>
                        Actions
                      </Box>
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {apps.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{g.name}<AccessChip grant={g} total={catalog.groups.length} /></TableCell>
                      <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap' }}>{formatDate(g.createdAt)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{g.lastUsedAt ? timeAgo(g.lastUsedAt) : 'Never'}</TableCell>
                      <TableCell align="right">
                        <Button size="small" color="inherit" startIcon={<TuneOutlinedIcon />} onClick={() => setToEdit(g)} aria-label={`Change what ${g.name} may do`}>
                          Access
                        </Button>
                        <Button size="small" color="inherit" startIcon={<LinkOffOutlinedIcon />} onClick={() => setToRevoke(g)} aria-label={`Disconnect ${g.name}`}>
                          Disconnect
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: { xs: 2.5, sm: 3 }, '&:last-child': { pb: { xs: 2.5, sm: 3 } } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', mb: 2 }}>
            <Box>
              <Typography variant="h6" component="h2">
                Personal tokens
              </Typography>
              <Typography variant="body2" color="text.secondary">
                For apps that cannot sign in. Treat a token like a password.
              </Typography>
            </Box>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setNewOpen(true)} disabled={!!noPerms}>
              New token
            </Button>
          </Box>
          {!loading && tokens.length === 0 ? (
            <Typography color="text.secondary">You have no personal tokens.</Typography>
          ) : (
            <TableContainer tabIndex={0} role="region" aria-label="Personal tokens">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Token</TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Expires</TableCell>
                    <TableCell>Last used</TableCell>
                    <TableCell align="right">
                      <Box component="span" sx={visuallyHidden}>
                        Actions
                      </Box>
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {tokens.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{g.name}<AccessChip grant={g} total={catalog.groups.length} /></TableCell>
                      <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, fontFamily: 'ui-monospace, Consolas, monospace' }}>
                        {g.hint ? `…${g.hint}` : '—'}
                      </TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, whiteSpace: 'nowrap' }}>{g.expiresAt ? formatDate(g.expiresAt) : 'Never'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{g.lastUsedAt ? timeAgo(g.lastUsedAt) : 'Never'}</TableCell>
                      <TableCell align="right">
                        <Button size="small" color="inherit" startIcon={<TuneOutlinedIcon />} onClick={() => setToEdit(g)} aria-label={`Change what token ${g.name} may do`}>
                          Access
                        </Button>
                        <Button size="small" color="inherit" startIcon={<KeyOutlinedIcon />} onClick={() => setToRevoke(g)} aria-label={`Revoke token ${g.name}`}>
                          Revoke
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      <EditAccessDialog
        grant={toEdit}
        catalog={catalog}
        onClose={() => setToEdit(null)}
        onSaved={() => {
          setToEdit(null);
          void load();
        }}
      />

      <NewTokenDialog
        catalog={catalog}
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(token, item) => {
          setNewOpen(false);
          setCreated({ token, item });
          void load();
        }}
      />

      <Dialog open={!!created} maxWidth="sm" fullWidth aria-labelledby="token-created-title">
        <DialogTitle id="token-created-title">Copy your new token</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="warning">This is the only time the token is shown. Copy it now and keep it somewhere safe.</Alert>
            {created && <CopyField label="Personal token" value={created.token} monospace />}
            <Typography variant="body2" color="text.secondary">
              Send it as <code>Authorization: Bearer &lt;token&gt;</code> to {mcpUrl || 'the MCP server URL'}.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => created && void copy(created.token, 'Token copied')} startIcon={<ContentCopyOutlinedIcon />}>
            Copy token
          </Button>
          <Button variant="contained" onClick={() => setCreated(null)}>
            Done
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!toRevoke}
        title={toRevoke?.kind === 'oauth' ? 'Disconnect app?' : 'Revoke token?'}
        message={
          toRevoke?.kind === 'oauth' ? (
            <>
              <strong>{toRevoke.name}</strong> will lose access to PrintFast CMS straight away. You can connect it again later.
            </>
          ) : (
            <>
              Anything using the token <strong>{toRevoke?.name}</strong> will stop working straight away.
            </>
          )
        }
        confirmLabel={toRevoke?.kind === 'oauth' ? 'Disconnect' : 'Revoke'}
        onClose={() => setToRevoke(null)}
        onConfirm={revoke}
      />
    </Stack>
  );
}

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;
