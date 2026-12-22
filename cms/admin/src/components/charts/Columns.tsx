import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { AXIS_TEXT, GRID, niceTicks } from './palette';
import { useWidth } from './useWidth';

export interface ColumnDatum {
  label: string;
  title: string;
  values: number[];
}
export interface ColumnSeries {
  name: string;
  color: string;
}

const H = 210;
const PAD = { top: 18, right: 8, bottom: 26, left: 30 };
const GAP = 2;
const MAX_BAR = 24;

/** Vertical bars: one series, or stacked (2px surface gap, 4px rounded top). Hover or focus a column for every value. */
export default function Columns({ data, series, unit, highlightMax }: { data: ColumnDatum[]; series: ColumnSeries[]; unit: string; highlightMax?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const w = Math.max(width, 260);
  const innerW = w - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const totals = data.map((d) => d.values.reduce((s, v) => s + v, 0));
  const ticks = niceTicks(Math.max(1, ...totals));
  const top = ticks[ticks.length - 1] || 1;
  const slot = innerW / Math.max(1, data.length);
  const bar = Math.min(MAX_BAR, slot * 0.6);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const maxTotal = Math.max(...totals);

  return (
    <Box ref={ref} sx={{ position: 'relative', width: '100%' }}>
      <svg width={w} height={H} role="img" aria-label={`${unit} by ${data.map((d) => d.label).join(', ')}`} style={{ display: 'block' }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
              {t}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          let acc = 0;
          const parts = d.values.map((v, k) => ({ v, k })).filter((p) => p.v > 0);
          return (
            <g key={d.label} opacity={hover !== null && hover !== i ? 0.55 : 1}>
              {parts.map((p, n) => {
                const y0 = y(acc);
                acc += p.v;
                const y1 = y(acc);
                const isTop = n === parts.length - 1;
                const h = Math.max(1, y0 - y1 - (isTop ? 0 : GAP));
                const r = isTop ? Math.min(4, h) : 0;
                const x0 = cx - bar / 2;
                const yt = y0 - h;
                // Square at the baseline and between segments; rounded only at the data end.
                const path = `M${x0},${yt + h} L${x0},${yt + r} Q${x0},${yt} ${x0 + r},${yt} L${x0 + bar - r},${yt} Q${x0 + bar},${yt} ${x0 + bar},${yt + r} L${x0 + bar},${yt + h} Z`;
                return <path key={p.k} d={path} fill={series[p.k].color} />;
              })}
              {highlightMax && maxTotal > 0 && totals[i] === maxTotal && (
                <text x={cx} y={y(totals[i]) - 6} textAnchor="middle" fontSize={12} fontWeight={700} fill="currentColor">
                  {totals[i]}
                </text>
              )}
              <text x={cx} y={H - 7} textAnchor="middle" fontSize={11} fill={AXIS_TEXT}>
                {d.label}
              </text>
              <rect
                x={PAD.left + slot * i}
                y={PAD.top}
                width={slot}
                height={innerH + 4}
                fill="transparent"
                tabIndex={0}
                style={{ outline: 'none' }}
                aria-label={`${d.title}: ${d.values.map((v, k) => `${v} ${series[k].name}`).join(', ')}`}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && (
        <Box
          role="status"
          sx={{
            position: 'absolute',
            top: 0,
            left: Math.min(Math.max(PAD.left + slot * hover + slot / 2 - 64, 0), w - 150),
            pointerEvents: 'none',
            bgcolor: 'background.paper',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1.5,
            boxShadow: 3,
            px: 1.25,
            py: 0.75,
            minWidth: 128,
            zIndex: 1,
          }}
        >
          <Typography variant="caption" color="text.secondary" component="div">
            {data[hover].title}
          </Typography>
          {series.map((s, k) => (
            <Box key={s.name} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Box component="span" sx={{ width: 12, height: 2, bgcolor: s.color, borderRadius: 1 }} />
              <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{data[hover].values[k]}</Typography>
              <Typography variant="body2" color="text.secondary">
                {series.length > 1 ? s.name : unit}
              </Typography>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
