import { Box, Tooltip, Typography } from '@mui/material';
import { formatNumber } from '../../utils/format';

export interface Part {
  name: string;
  value: number;
  color: string;
}

/**
 * One whole split into parts: a thin 8px bar, fully rounded, parts separated by a 2px gap and sized
 * by value (a part at zero draws nothing). The legend names each part with its number.
 */
export default function SegmentedBar({ parts, label }: { parts: Part[]; label: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <Box>
      <Box role="img" aria-label={`${label}: ${parts.map((p) => `${p.value} ${p.name}`).join(', ')}`} sx={{ display: 'flex', gap: '2px', height: 8, borderRadius: 999, overflow: 'hidden', bgcolor: total ? 'transparent' : 'grey.100' }}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <Tooltip key={p.name} title={`${p.name}: ${formatNumber(p.value)} (${Math.round((p.value / total) * 100)}%)`} arrow>
              <Box sx={{ flex: p.value, bgcolor: p.color, minWidth: 6 }} />
            </Tooltip>
          ))}
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 1, display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
        {parts.map((p) => (
          <Box component="li" key={p.name} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box component="span" aria-hidden sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: p.color }} />
            <Typography variant="body2" color="text.secondary">
              {p.name}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {formatNumber(p.value)}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
