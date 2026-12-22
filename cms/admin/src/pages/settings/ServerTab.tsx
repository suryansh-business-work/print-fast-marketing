import { useCallback, useEffect, useState } from 'react';
import { Alert, Avatar, Box, Button, Card, CardContent, CircularProgress, Grid, LinearProgress, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import RefreshIcon from '@mui/icons-material/Refresh';
import MemoryOutlinedIcon from '@mui/icons-material/MemoryOutlined';
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined';
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined';
import DeveloperBoardOutlinedIcon from '@mui/icons-material/DeveloperBoardOutlined';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import TerminalOutlinedIcon from '@mui/icons-material/TerminalOutlined';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useFeatures } from '../../features/FeaturesContext';
import TerminalDrawer from './TerminalDrawer';
import type { ServerStats } from '../../types';
import { formatBytes, formatNumber, humanizeDuration } from '../../utils/format';
import { brand } from '../../theme';

const REFRESH_MS = 15_000;

function pct(used: number, total: number) {
  return total > 0 ? Math.min(100, Math.max(0, (used / total) * 100)) : 0;
}

function barColor(p: number): 'success' | 'warning' | 'error' {
  return p >= 90 ? 'error' : p >= 75 ? 'warning' : 'success';
}

function StatCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
          <Avatar variant="rounded" sx={{ bgcolor: alpha(brand.navy, 0.08), color: brand.navy, borderRadius: 2.5 }}>
            {icon}
          </Avatar>
          <Typography variant="h6">{title}</Typography>
        </Box>
        {children}
      </CardContent>
    </Card>
  );
}

function Usage({ used, total, label, name }: { used: number; total: number; label?: string; name: string }) {
  const p = pct(used, total);
  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 1 }}>
        <Typography variant="h5">{p.toFixed(0)}%</Typography>
        <Typography variant="body2" color="text.secondary">
          {formatBytes(used)} of {formatBytes(total)}
        </Typography>
      </Box>
      <LinearProgress variant="determinate" value={Math.round(p)} color={barColor(p)} aria-label={`${name} used`} />
      {label && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          {label}
        </Typography>
      )}
    </Box>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.75, borderBottom: `1px solid ${brand.ink100}`, '&:last-of-type': { borderBottom: 0 } }}>
      <Typography variant="body2" color="text.secondary">
        {k}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right', wordBreak: 'break-word' }}>
        {v}
      </Typography>
    </Box>
  );
}

export default function ServerTab() {
  const { user } = useAuth();
  const canTerminal = useFeatures().on('server.terminal') && user?.role === 'owner';
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { stats } = await api.get<{ stats: ServerStats }>('/settings/server');
      setStats(stats);
      setError(null);
      setUpdatedAt(new Date());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const s = stats;
  const cores = s?.cpu.cores || 1;

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2.5, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
          {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()} · refreshes every 15 seconds` : 'Loading server statistics…'}
        </Typography>
        {canTerminal && (
          <Button variant="contained" color="secondary" onClick={() => setTerminalOpen(true)} startIcon={<TerminalOutlinedIcon />}>
            Open terminal
          </Button>
        )}
        <Button variant="outlined" color="secondary" onClick={() => void load()} disabled={loading} startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}>
          Refresh
        </Button>
      </Box>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!s && !error && <LinearProgress />}
      {s && (
        <Grid container spacing={2.5}>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <StatCard title="Memory (RAM)" icon={<MemoryOutlinedIcon />}>
              <Usage name="Memory" used={s.memory.used} total={s.memory.total} label={`${formatBytes(s.memory.free)} free`} />
            </StatCard>
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <StatCard title="Disk" icon={<StorageOutlinedIcon />}>
              <Usage name="Disk" used={s.disk.used} total={s.disk.total} label={`${formatBytes(s.disk.free)} free on ${s.disk.path}`} />
            </StatCard>
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <StatCard title="Uploads" icon={<PhotoLibraryOutlinedIcon />}>
              <Stack direction="row" spacing={4}>
                <Box>
                  <Typography variant="h5">{formatNumber(s.uploads.count)}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    files
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="h5">{formatBytes(s.uploads.bytes)}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    total size
                  </Typography>
                </Box>
              </Stack>
              {s.disk.total > 0 && (
                <>
                  <LinearProgress variant="determinate" value={Math.round(pct(s.uploads.bytes, s.disk.total))} sx={{ mt: 2 }} color="secondary" aria-label="Share of the disk used by uploads" />
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    {pct(s.uploads.bytes, s.disk.total).toFixed(2)}% of the disk
                  </Typography>
                </>
              )}
            </StatCard>
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <StatCard title="CPU" icon={<DeveloperBoardOutlinedIcon />}>
              <Typography sx={{ fontWeight: 600, mb: 1.5 }}>{s.cpu.model}</Typography>
              <KV k="Cores" v={s.cpu.cores} />
              {(['1 min', '5 min', '15 min'] as const).map((label, i) => {
                const load = s.cpu.load[i] ?? 0;
                const p = pct(load, cores);
                return (
                  <Box key={label} sx={{ mt: 1.25 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                      <Typography variant="body2" color="text.secondary">
                        Load {label}
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {load.toFixed(2)}
                      </Typography>
                    </Box>
                    <LinearProgress variant="determinate" value={Math.round(p)} color={barColor(p)} aria-label={`CPU load, ${label}`} />
                  </Box>
                );
              })}
            </StatCard>
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <StatCard title="Database" icon={<DnsOutlinedIcon />}>
              <KV k="Name" v={s.database.name} />
              <KV k="Data size" v={formatBytes(s.database.dataSize)} />
              <KV k="Storage size" v={formatBytes(s.database.storageSize)} />
              <KV k="Objects" v={formatNumber(s.database.objects)} />
              <KV k="Collections" v={formatNumber(s.database.collections)} />
            </StatCard>
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <StatCard title="Process & OS" icon={<TerminalOutlinedIcon />}>
              <KV k="Node.js" v={s.process.node} />
              <KV k="Process uptime" v={humanizeDuration(s.process.uptime)} />
              <KV k="Process memory (RSS)" v={formatBytes(s.process.rss)} />
              <KV k="Heap used" v={formatBytes(s.process.heapUsed)} />
              <KV k="Hostname" v={s.os.hostname} />
              <KV k="OS" v={`${s.os.platform} ${s.os.release}`} />
              <KV k="OS uptime" v={humanizeDuration(s.os.uptime)} />
            </StatCard>
          </Grid>
        </Grid>
      )}
      {canTerminal && <TerminalDrawer open={terminalOpen} onClose={() => setTerminalOpen(false)} />}
    </>
  );
}
