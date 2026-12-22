import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, AlertTitle, Box, Card, CardContent, Chip, Link, Stack, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LoadingScreen from '../../components/LoadingScreen';
import { api, errorMessage } from '../../api/client';
import { useFeatures } from '../../features/FeaturesContext';
import { formatDate, formatDateTime, timeAgo } from '../../utils/format';
import { CertificatesCard, type SyncStatus } from './DomainsTab';

// Server: cms/server/src/routes/domains.ts (GET /domains/status, PUT /domains/ssl, POST /domains/ssl/renew|check),
// lib/domainSync.ts. The server agent (pf-domain-sync) does the renewing; this page asks it to.
const WARN_DAYS = 20;
const DANGER_DAYS = 7;

/** Expiry at a glance, then the certificate list, renew buttons and the schedule (shared with Domains & DNS). */
export default function SslTab() {
  const showExpiry = useFeatures().on('domains.ssl.expiry');
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<SyncStatus>('/domains/status')
      .then(setSync)
      .catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(() => {
    load();
    // The agent reports every minute: keep a renewal in progress visible.
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 20_000);
    return () => clearInterval(t);
  }, [load]);

  if (error && !sync) return <Alert severity="error">{error}</Alert>;
  if (!sync) return <LoadingScreen />;

  const known = sync.certificates.filter((c) => c.daysLeft !== null);
  const soonest = [...known].sort((a, b) => (a.daysLeft as number) - (b.daysLeft as number))[0];
  const expired = sync.certificates.filter((c) => c.daysLeft !== null && c.daysLeft < 0).length;
  const dueSoon = known.filter((c) => (c.daysLeft as number) >= 0 && (c.daysLeft as number) <= WARN_DAYS).length;
  const healthy = known.length - expired - dueSoon;

  const tone: 'error' | 'warning' | 'success' | 'info' = !sync.certificates.length
    ? 'info'
    : expired || (soonest && (soonest.daysLeft as number) <= DANGER_DAYS)
      ? 'error'
      : dueSoon
        ? 'warning'
        : 'success';

  return (
    <Stack spacing={3}>
      {!sync.agent.configured || sync.agent.stale ? (
        <Alert severity="warning">
          <AlertTitle>The server agent isn’t reporting</AlertTitle>
          {sync.agent.message || 'Certificates are renewed by the agent on the server, so the list and the buttons below may be out of date.'}{' '}
          {sync.agent.lastReportAt && <>Last report {timeAgo(sync.agent.lastReportAt)}.</>}
        </Alert>
      ) : null}

      {showExpiry && (
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <LockOutlinedIcon color={tone === 'info' ? 'disabled' : tone} sx={{ fontSize: 36 }} aria-hidden />
              <Box>
                <Typography variant="h6" component="h2">
                  {!sync.certificates.length
                    ? 'No certificate list yet'
                    : soonest
                      ? soonest.daysLeft! < 0
                        ? `${soonest.name} has expired`
                        : `Next expiry: ${soonest.name} in ${soonest.daysLeft} day${soonest.daysLeft === 1 ? '' : 's'}`
                      : 'Expiry dates unknown'}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {soonest?.expiresAt ? `Expires ${formatDate(soonest.expiresAt)}. ` : ''}
                  {sync.ssl.lastFullCheckAt ? `Last full check ${formatDateTime(sync.ssl.lastFullCheckAt)}.` : 'No full check has run yet.'}
                </Typography>
              </Box>
            </Stack>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }} aria-label="Certificate summary">
              <Chip color="success" variant={healthy > 0 ? 'filled' : 'outlined'} label={`${Math.max(healthy, 0)} healthy`} />
              <Chip color="warning" variant={dueSoon > 0 ? 'filled' : 'outlined'} label={`${dueSoon} expiring within ${WARN_DAYS} days`} />
              <Chip color="error" variant={expired > 0 ? 'filled' : 'outlined'} label={`${expired} expired`} />
            </Stack>
          </Stack>
        </CardContent>
      </Card>
      )}

      <CertificatesCard sync={sync} onChange={setSync} />

      <Typography variant="body2" color="text.secondary">
        Add or remove the domains these certificates cover under{' '}
        <Link component={RouterLink} to="/settings/domains">
          Domains &amp; DNS
        </Link>
        .
      </Typography>
    </Stack>
  );
}
