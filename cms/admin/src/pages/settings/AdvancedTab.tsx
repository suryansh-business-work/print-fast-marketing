import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Divider,
  IconButton,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { api, ApiError, errorMessage } from '../../api/client';
import { useNotify } from '../../components/Notify';
import { useFeatures } from '../../features/FeaturesContext';
import { brand } from '../../theme';

// Settings → Advanced (only listed with ?af=1). Feature switches for the whole
// CMS, behind a separate password. Server: routes/features.ts, lib/features.ts.

interface FeatureDef {
  key: string;
  label: string;
  description?: string;
  defaultOff?: boolean;
  children?: FeatureDef[];
}

interface AdvancedState {
  tree: FeatureDef[];
  stored: Record<string, boolean>;
  usingDefaultPassword: boolean;
  passwordChangedAt: string | null;
}

const TOKEN_KEY = 'pf-advanced-unlock';

function readToken(): { token: string; expiresAt: string } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null') as { token: string; expiresAt: string } | null;
    return v && new Date(v.expiresAt).getTime() > Date.now() ? v : null;
  } catch {
    return null;
  }
}

/** Keys that stay off until switched on (the server sends them as `defaultOff` in the tree). */
const offByDefault = new Set<string>();
const collectDefaultOff = (defs: FeatureDef[]) => {
  for (const d of defs) {
    if (d.defaultOff) offByDefault.add(d.key);
    if (d.children) collectDefaultOff(d.children);
  }
};
const ownState = (stored: Record<string, boolean>, key: string) => (offByDefault.has(key) ? stored[key] === true : stored[key] !== false);

/** Effective state: a key is on unless it or a parent is off (stored false, or a default-off key not stored true). */
const effective = (stored: Record<string, boolean>, key: string) => {
  const parts = key.split('.');
  for (let i = 1; i <= parts.length; i++) if (!ownState(stored, parts.slice(0, i).join('.'))) return false;
  return true;
};

function FeatureRow({ def, depth, stored, onToggle }: { def: FeatureDef; depth: number; stored: Record<string, boolean>; onToggle: (key: string, on: boolean) => void }) {
  const [open, setOpen] = useState(depth === 0);
  const ownOn = ownState(stored, def.key);
  const parentOff = !effective(stored, def.key) && ownOn;
  const kids = def.children ?? [];
  const offKids = kids.filter((k) => !effective(stored, k.key)).length;
  const id = `feat-${def.key.replace(/\./g, '-')}`;

  return (
    <Box sx={{ borderTop: depth === 0 ? `1px solid ${brand.ink100}` : 'none' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', py: 1.25, pl: 1 + depth * 3.5, pr: 1, opacity: parentOff ? 0.55 : 1 }}>
        {kids.length ? (
          <IconButton size="small" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={`${id}-children`} aria-label={`${open ? 'Collapse' : 'Expand'} ${def.label}`}>
            <ExpandMoreIcon sx={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
          </IconButton>
        ) : (
          <Box sx={{ width: 34 }} />
        )}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="label" htmlFor={id} sx={{ cursor: 'pointer', fontWeight: depth === 0 ? 700 : 500 }}>
            {def.label}
          </Typography>
          {def.description && (
            <Typography variant="body2" color="text.secondary">
              {def.description}
            </Typography>
          )}
          {parentOff && (
            <Typography variant="caption" color="text.secondary">
              Off because a section above it is off
            </Typography>
          )}
        </Box>
        {kids.length > 0 && offKids > 0 && ownOn && !parentOff && <Chip size="small" label={`${offKids} of ${kids.length} off`} variant="outlined" />}
        <Switch id={id} checked={ownOn} onChange={(e) => onToggle(def.key, e.target.checked)} />
      </Stack>
      {kids.length > 0 && (
        <Collapse in={open} id={`${id}-children`}>
          {kids.map((k) => (
            <FeatureRow key={k.key} def={k} depth={depth + 1} stored={stored} onToggle={onToggle} />
          ))}
        </Collapse>
      )}
    </Box>
  );
}

export default function AdvancedTab() {
  const notify = useNotify();
  const { reload } = useFeatures();
  const [unlock, setUnlock] = useState(readToken);
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<AdvancedState | null>(null);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [newPw, setNewPw] = useState('');
  const [newPwError, setNewPwError] = useState('');

  const headers = useMemo(() => (unlock ? { 'X-PF-Advanced': unlock.token } : undefined), [unlock]);

  const lock = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setUnlock(null);
    setState(null);
  }, []);

  const load = useCallback(async () => {
    if (!headers) return;
    try {
      const r = await api.get<AdvancedState>('/features/advanced', undefined, headers);
      collectDefaultOff(r.tree);
      setState(r);
      setDraft(r.stored ?? {});
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) lock();
      else notify(errorMessage(err), 'error');
    }
  }, [headers, lock, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  // Lock again when the token runs out.
  useEffect(() => {
    if (!unlock) return;
    const ms = new Date(unlock.expiresAt).getTime() - Date.now();
    const t = setTimeout(lock, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [unlock, lock]);

  const submitUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setBusy(true);
    try {
      const r = await api.post<{ token: string; expiresAt: string }>('/features/unlock', { password });
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(r));
      setUnlock(r);
      setPassword('');
    } catch (err) {
      setPwError(errorMessage(err, 'Could not unlock'));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key: string, on: boolean) => setDraft((d) => {
    const next = { ...d };
    // Default-off keys are "on" only when stored true; everything else is "off" only when stored false.
    if (offByDefault.has(key)) {
      if (on) next[key] = true;
      else delete next[key];
    } else if (on) delete next[key];
    else next[key] = false;
    return next;
  });

  const dirty = state ? JSON.stringify(Object.entries(draft).sort()) !== JSON.stringify(Object.entries(state.stored ?? {}).sort()) : false;

  const save = async () => {
    if (!headers) return;
    setBusy(true);
    try {
      const r = await api.put<{ stored: Record<string, boolean> }>('/features', { features: draft }, headers);
      setState((s) => (s ? { ...s, stored: r.stored } : s));
      setDraft(r.stored);
      await reload();
      notify('Feature switches saved');
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) lock();
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    if (!headers) return;
    setNewPwError('');
    try {
      await api.put('/features/password', { password: newPw }, headers);
      setNewPw('');
      setState((s) => (s ? { ...s, usingDefaultPassword: false, passwordChangedAt: new Date().toISOString() } : s));
      notify('Advanced password changed');
    } catch (err) {
      setNewPwError(errorMessage(err));
    }
  };

  if (!unlock) {
    return (
      <Card sx={{ maxWidth: 520 }}>
        <CardContent component="form" onSubmit={submitUnlock} sx={{ p: 3 }}>
          <Stack direction="row" spacing={1.5} sx={{ mb: 2, alignItems: 'center' }}>
            <LockOutlinedIcon sx={{ color: brand.navy }} />
            <Typography variant="h6" component="h2">
              Advanced features are locked
            </Typography>
          </Stack>
          <Typography color="text.secondary" sx={{ mb: 2.5 }}>
            Enter the advanced password to switch CMS features on or off. It is separate from your sign-in password.
          </Typography>
          <TextField type="password" label="Advanced password" value={password} onChange={(e) => setPassword(e.target.value)} error={!!pwError} helperText={pwError || ' '} autoFocus fullWidth autoComplete="off" />
          <Button type="submit" variant="contained" disabled={!password || busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <LockOpenOutlinedIcon />} sx={{ mt: 1 }}>
            Unlock
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Stack spacing={3}>
      <Alert
        severity="info"
        icon={<LockOpenOutlinedIcon />}
        action={
          <Button color="inherit" size="small" onClick={lock}>
            Lock now
          </Button>
        }
      >
        Unlocked until {new Date(unlock.expiresAt).toLocaleTimeString()}. Switched-off features disappear from the menu and their API refuses requests, for every admin and connected AI app.
      </Alert>

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { sm: 'center' } }}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="h6" component="h2">
                Feature switches
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Turning a section off turns off everything inside it. Nothing is deleted: switch it back on and it returns as it was.
              </Typography>
            </Box>
            <Stack direction="row" spacing={1}>
              <Button color="inherit" disabled={!dirty || busy} onClick={() => setDraft(state?.stored ?? {})}>
                Discard
              </Button>
              <Button variant="contained" disabled={!dirty || busy} onClick={save} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
                Save switches
              </Button>
            </Stack>
          </Stack>
          {!state ? (
            <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
              <CircularProgress size={28} aria-label="Loading switches" />
            </Box>
          ) : (
            <Box sx={{ borderBottom: `1px solid ${brand.ink100}` }}>
              {state.tree.map((d) => (
                <FeatureRow key={d.key} def={d} depth={0} stored={draft} onToggle={toggle} />
              ))}
            </Box>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Typography variant="h6" component="h2">
            Advanced password
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {state?.usingDefaultPassword ? 'Still the default password. Change it so only the people who should can switch features.' : 'Custom password set.'}
          </Typography>
          {state?.usingDefaultPassword && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              The default advanced password is in use.
            </Alert>
          )}
          <Divider sx={{ mb: 2 }} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
            <TextField
              type="password"
              label="New advanced password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              error={!!newPwError}
              helperText={newPwError || 'At least 8 characters, with a letter and a number.'}
              autoComplete="new-password"
              sx={{ minWidth: 300 }}
            />
            <Button variant="outlined" disabled={newPw.length < 8} onClick={changePassword} sx={{ mt: { sm: 1 } }}>
              Change password
            </Button>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
