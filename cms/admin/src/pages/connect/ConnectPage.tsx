import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Avatar, Box, Button, CircularProgress, Divider, Paper, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import WebOutlinedIcon from '@mui/icons-material/WebOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import Logo from '../../components/Logo';
import AccessPicker from '../../components/AccessPicker';
import { api, ApiError, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import type { ConnectRequest, Permission } from '../../types';
import { brand } from '../../theme';

/** What an AI app can do over MCP for each permission (settings/admins add nothing). */
const ABILITIES: Partial<Record<Permission, { text: string; Icon: typeof ArticleOutlinedIcon }>> = {
  blogs: { text: 'Write and publish blog posts, and manage categories, tags and authors', Icon: ArticleOutlinedIcon },
  pages: { text: 'Create and edit website pages', Icon: WebOutlinedIcon },
  forms: { text: 'Read form submissions', Icon: InboxOutlinedIcon },
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        p: { xs: 2, sm: 4 },
        background: `radial-gradient(800px 420px at 90% -10%, ${alpha(brand.red, 0.25)}, transparent 60%), linear-gradient(160deg, ${brand.navy} 0%, ${brand.navyDeep} 100%)`,
      }}
    >
      <Box sx={{ width: '100%', maxWidth: 480 }}>
        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 3 }}>
          <Logo variant="onDark" height={52} />
        </Box>
        <Paper elevation={1} sx={{ p: { xs: 3, sm: 4 }, border: `1px solid ${brand.ink100}` }}>
          {children}
        </Paper>
        <Typography variant="body2" sx={{ textAlign: 'center', mt: 3, color: alpha('#fff', 0.78) }}>
          PrintFast CMS · AI connections
        </Typography>
      </Box>
    </Box>
  );
}

export default function ConnectPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [request, setRequest] = useState<ConnectRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [access, setAccess] = useState<string[] | null>(null);

  useEffect(() => {
    document.title = 'Connect an AI app · PrintFast CMS';
    let active = true;
    api
      .get<{ request: ConnectRequest }>(`/connections/requests/${encodeURIComponent(id ?? '')}`)
      .then((r) => active && setRequest(r.request))
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) setExpired(true);
        else setError(errorMessage(err, 'Could not load this connection request.'));
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  const decide = async (action: 'approve' | 'deny') => {
    setBusy(action);
    setError(null);
    try {
      const { redirect } = await api.post<{ redirect: string }>(`/connections/requests/${encodeURIComponent(id ?? '')}/${action}`, action === 'approve' ? { access } : undefined);
      window.location.assign(redirect);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setExpired(true);
      else setError(errorMessage(err));
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <Shell>
        <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
          <CircularProgress aria-label="Loading the connection request" />
        </Box>
      </Shell>
    );
  }

  if (expired || !request) {
    return (
      <Shell>
        <Typography variant="h5" component="h1">
          {expired ? 'This request has expired' : 'Something went wrong'}
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 1.5 }}>
          {expired
            ? 'Connection requests are only valid for a few minutes. Go back to your AI app and start connecting PrintFast CMS again.'
            : error}
        </Typography>
        <Button component={RouterLink} to="/" variant="outlined" color="secondary" sx={{ mt: 3 }}>
          Go to the admin portal
        </Button>
      </Shell>
    );
  }

  const abilities = request.permissions.map((p) => ABILITIES[p]).filter((a): a is NonNullable<typeof a> => !!a);
  const logo = /^https:\/\//i.test(request.logoUri) ? request.logoUri : '';

  return (
    <Shell>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2.5 }}>
        <Avatar src={logo || undefined} alt="" variant="rounded" sx={{ width: 56, height: 56, bgcolor: brand.redTint, color: 'primary.main' }}>
          <SmartToyOutlinedIcon />
        </Avatar>
        <Typography variant="h5" component="h1" sx={{ wordBreak: 'break-word' }}>
          {request.clientName} wants to connect to PrintFast CMS
        </Typography>
      </Stack>
      <Typography>
        It will act as <strong>{user?.email}</strong>.
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 0.5 }}>
        You’ll be sent back to <strong>{request.redirectHost}</strong>.
      </Typography>

      <Divider sx={{ my: 2.5 }} />

      <Typography variant="subtitle1" component="h2" sx={{ mb: 1 }}>
        {request.clientName} will be able to:
      </Typography>
      {abilities.length ? (
        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 1.25 }}>
          {abilities.map(({ text, Icon }) => (
            <Box component="li" key={text} sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
              <Icon fontSize="small" sx={{ color: 'primary.main', mt: 0.25 }} />
              <Typography>{text}</Typography>
            </Box>
          ))}
        </Box>
      ) : (
        <Typography color="text.secondary">Nothing: your account has no blog, page or form permissions to share.</Typography>
      )}

      <Typography variant="subtitle1" component="h2" sx={{ mt: 2.5, mb: 1 }}>
        Limit what it may do
      </Typography>
      <AccessPicker value={access} onChange={setAccess} groups={request.accessGroups} presets={request.accessPresets} />

      <Alert severity="warning" icon={<WarningAmberOutlinedIcon />} sx={{ mt: 2.5 }}>
        With full access the AI can make changes as you, including publishing. You can disconnect it any time under <strong>Settings → AI connections</strong>.
      </Alert>

      {!request.canApprove && (
        <Alert severity="info" sx={{ mt: 2 }}>
          Your account cannot approve AI connections. Ask the owner to give you blog, page or form access.
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}

      <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1.5} sx={{ mt: 3, justifyContent: 'flex-end' }}>
        <Button
          variant="outlined"
          color="secondary"
          disabled={busy !== null}
          onClick={() => void decide('deny')}
          startIcon={busy === 'deny' ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          Deny
        </Button>
        <Button
          variant="contained"
          disabled={busy !== null || !request.canApprove}
          onClick={() => void decide('approve')}
          startIcon={busy === 'approve' ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          Allow
        </Button>
      </Stack>
    </Shell>
  );
}
