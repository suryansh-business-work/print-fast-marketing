import { Box, Card, Skeleton, Typography } from '@mui/material';
import type { MediaStorage } from '../../types';
import { formatBytes, formatNumber } from '../../utils/format';
import { brand } from '../../theme';
import { KIND_META, KINDS, plural } from './mediaUtils';

const OTHER = { label: 'Other files on the server', color: brand.ink500 };
const FREE = { label: 'Free', color: brand.ink100 };

export default function StorageBar({ storage, error }: { storage: MediaStorage | null; error?: string | null }) {
  if (error) {
    return (
      <Card sx={{ p: 2.5, mb: 3 }}>
        <Typography color="text.secondary">Storage details are not available right now.</Typography>
      </Card>
    );
  }
  if (!storage) {
    return (
      <Card sx={{ p: 2.5, mb: 3 }}>
        <Skeleton width={240} height={28} />
        <Skeleton variant="rounded" height={14} sx={{ my: 1.5 }} />
        <Skeleton width="70%" />
      </Card>
    );
  }

  const { disk, library, byKind } = storage;
  const hasDisk = disk.total > 0;
  const total = hasDisk ? disk.total : Math.max(library.bytes, 1);
  const other = hasDisk ? Math.max(0, disk.used - library.bytes) : 0;
  const free = hasDisk ? disk.free : 0;

  const segments = [
    ...KINDS.map((k) => ({ key: k, label: KIND_META[k].plural, color: KIND_META[k].color, bytes: byKind[k]?.bytes ?? 0, count: byKind[k]?.count ?? 0 })),
    ...(hasDisk ? [{ key: 'other', label: OTHER.label, color: OTHER.color, bytes: other, count: -1 }] : []),
  ];
  const pct = (b: number) => (b / total) * 100;
  const usedPct = hasDisk ? Math.round((disk.used / disk.total) * 100) : 0;

  const summary = hasDisk
    ? `${formatBytes(disk.used)} used of ${formatBytes(disk.total)} · ${formatBytes(disk.free)} free`
    : `Media library uses ${formatBytes(library.bytes)}`;
  const spoken =
    `Storage: ${summary}. Media library ${formatBytes(library.bytes)} in ${plural(library.count, 'file')}: ` +
    KINDS.map((k) => `${KIND_META[k].plural} ${formatBytes(byKind[k]?.bytes ?? 0)}`).join(', ') +
    (hasDisk ? `. Other files ${formatBytes(other)}.` : '.');

  return (
    <Card component="section" aria-labelledby="storage-title" sx={{ p: { xs: 2, sm: 2.5 }, mb: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
        <Typography id="storage-title" variant="h6" component="h2">
          Storage
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {summary}
          {hasDisk && (
            <Box component="span" sx={{ color: usedPct >= 90 ? 'error.main' : 'text.secondary', fontWeight: 400 }}>
              {' '}
              ({usedPct}% used)
            </Box>
          )}
        </Typography>
      </Box>
      <Box
        role="img"
        aria-label={spoken}
        sx={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', bgcolor: FREE.color, border: `1px solid ${brand.ink200}` }}
      >
        {segments.map((s) =>
          s.bytes > 0 ? (
            <Box
              key={s.key}
              title={`${s.label}: ${formatBytes(s.bytes)}`}
              sx={{ width: `${pct(s.bytes)}%`, minWidth: 3, bgcolor: s.color, '& + &': { borderLeft: '1px solid #fff' } }}
            />
          ) : null,
        )}
      </Box>
      <Box component="ul" aria-hidden sx={{ listStyle: 'none', p: 0, m: 0, mt: 1.5, display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.75 }}>
        {segments.map((s) => (
          <Box component="li" key={s.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 13 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: s.color, flexShrink: 0 }} />
            <Box component="span" sx={{ fontWeight: 600 }}>
              {s.label}
            </Box>
            <Box component="span" sx={{ color: 'text.secondary' }}>
              {formatBytes(s.bytes)}
              {s.count >= 0 ? ` · ${formatNumber(s.count)}` : ''}
            </Box>
          </Box>
        ))}
        {hasDisk && (
          <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 13 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: FREE.color, border: `1px solid ${brand.ink500}`, flexShrink: 0 }} />
            <Box component="span" sx={{ fontWeight: 600 }}>
              {FREE.label}
            </Box>
            <Box component="span" sx={{ color: 'text.secondary' }}>
              {formatBytes(free)}
            </Box>
          </Box>
        )}
      </Box>
    </Card>
  );
}
