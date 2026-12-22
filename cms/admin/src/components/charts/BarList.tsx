import { Box, Tooltip, Typography } from '@mui/material';
import { formatNumber } from '../../utils/format';

export interface BarRow {
  label: string;
  value: number;
  /** Shown in the tooltip, e.g. "42% of submissions". */
  hint?: string;
  color: string;
}

/**
 * Horizontal bars for a ranked list: thin (10px), square at the baseline, rounded at the data end,
 * the value at the tip. The name is the row label; the share and anything else go in the tooltip.
 */
export default function BarList({ rows }: { rows: BarRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 1.5 }}>
      {rows.map((r) => (
        <Tooltip key={r.label} title={`${r.label}: ${formatNumber(r.value)}${r.hint ? ` · ${r.hint}` : ''}`} placement="top-start" arrow>
          <Box component="li" tabIndex={0} sx={{ display: 'grid', gap: 0.5, outline: 'none', '&:focus-visible .bar-track': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
            <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
              {r.label}
            </Typography>
            <Box className="bar-track" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ height: 10, width: `${Math.max(2, (r.value / max) * 100)}%`, bgcolor: r.color, borderRadius: '0 4px 4px 0', transition: 'width .3s' }} />
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 700, minWidth: 28, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber(r.value)}
              </Typography>
            </Box>
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}
