import { useMemo, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { AXIS_TEXT, GRID, niceTicks, SURFACE } from './palette';
import { useWidth } from './useWidth';

export interface AreaPoint {
  /** Axis label, e.g. "Dec 3". */
  label: string;
  /** Tooltip heading, e.g. "Tuesday, Dec 3". */
  title: string;
  value: number;
}

const H = 230;
const PAD = { top: 14, right: 16, bottom: 26, left: 34 };

/**
 * One series over time: a 2px line over a ~10% wash, hairline grid, an end dot with a surface ring,
 * a dashed average line (named, with its number), and a crosshair that snaps to the nearest day.
 * Arrow keys move the crosshair when the chart has focus.
 */
export default function AreaChart({ data, color, unit, averageLabel = 'Average' }: { data: AreaPoint[]; color: string; unit: string; averageLabel?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const g = useMemo(() => {
    const w = Math.max(width, 280);
    const innerW = w - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const max = Math.max(1, ...data.map((d) => d.value));
    const ticks = niceTicks(max);
    const top = ticks[ticks.length - 1] || 1;
    const x = (i: number) => PAD.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
    const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
    const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
    const area = data.length ? `${line} L${x(data.length - 1).toFixed(1)},${(PAD.top + innerH).toFixed(1)} L${x(0).toFixed(1)},${(PAD.top + innerH).toFixed(1)} Z` : '';
    const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 76))));
    const total = data.reduce((s, d) => s + d.value, 0);
    return { w, innerH, ticks, x, y, line, area, every, avg: data.length ? total / data.length : 0 };
  }, [data, width]);

  const last = data.length - 1;
  const shown = hover ?? null;
  const move = (clientX: number, rect: DOMRect) => {
    if (!data.length) return;
    const rel = ((clientX - rect.left - PAD.left) / Math.max(1, g.w - PAD.left - PAD.right)) * (data.length - 1);
    setHover(Math.min(last, Math.max(0, Math.round(rel))));
  };
  const avgText = `${averageLabel} ${g.avg >= 10 ? Math.round(g.avg) : g.avg.toFixed(1)}`;

  return (
    <Box ref={ref} sx={{ position: 'relative', width: '100%' }}>
      <svg width={g.w} height={H} role="img" aria-label={`${unit} per day, ${data.length} days. ${avgText} a day.`} style={{ display: 'block', overflow: 'visible' }}>
        {g.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={g.w - PAD.right} y1={g.y(t)} y2={g.y(t)} stroke={GRID} strokeWidth={1} />
            <text x={PAD.left - 8} y={g.y(t) + 4} textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
              {t}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          (i % g.every === 0 && last - i >= g.every * 0.7) || i === last ? (
            <text key={d.label + i} x={g.x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} fontSize={11} fill={AXIS_TEXT}>
              {d.label}
            </text>
          ) : null,
        )}
        {g.area && <path d={g.area} fill={color} fillOpacity={0.1} />}
        {g.avg > 0 && (
          <g>
            <line x1={PAD.left} x2={g.w - PAD.right} y1={g.y(g.avg)} y2={g.y(g.avg)} stroke={AXIS_TEXT} strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={g.w - PAD.right - 8} y={g.y(g.avg) - 6} textAnchor="end" fontSize={11} fill={AXIS_TEXT} stroke={SURFACE} strokeWidth={3} paintOrder="stroke">
              {avgText}
            </text>
          </g>
        )}
        {g.line && <path d={g.line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
        {last >= 0 && <circle cx={g.x(last)} cy={g.y(data[last].value)} r={4} fill={color} stroke={SURFACE} strokeWidth={2} />}
        {shown !== null && (
          <g pointerEvents="none">
            <line x1={g.x(shown)} x2={g.x(shown)} y1={PAD.top} y2={PAD.top + g.innerH} stroke={AXIS_TEXT} strokeWidth={1} />
            <circle cx={g.x(shown)} cy={g.y(data[shown].value)} r={4.5} fill={color} stroke={SURFACE} strokeWidth={2} />
          </g>
        )}
        <rect
          x={PAD.left}
          y={0}
          width={Math.max(0, g.w - PAD.left - PAD.right)}
          height={H - PAD.bottom}
          fill="transparent"
          tabIndex={0}
          style={{ outline: 'none' }}
          aria-label={`${unit} chart: use the arrow keys to read each day`}
          onPointerMove={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerDown={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover((h) => h ?? last)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? last) - 1));
            else if (e.key === 'ArrowRight') setHover((h) => Math.min(last, (h ?? last) + 1));
            else if (e.key === 'Home') setHover(0);
            else if (e.key === 'End') setHover(last);
            else return;
            e.preventDefault();
          }}
        />
      </svg>
      {shown !== null && data[shown] && (
        <Box
          role="status"
          sx={{
            position: 'absolute',
            top: 4,
            left: Math.min(Math.max(g.x(shown) + 12, 0), g.w - 150),
            pointerEvents: 'none',
            bgcolor: 'background.paper',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1.5,
            boxShadow: 3,
            px: 1.25,
            py: 0.75,
            minWidth: 128,
          }}
        >
          <Typography variant="caption" color="text.secondary" component="div">
            {data[shown].title}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box component="span" sx={{ width: 12, height: 2, bgcolor: color, borderRadius: 1 }} />
            <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{data[shown].value}</Typography>
            <Typography variant="body2" color="text.secondary">
              {data[shown].value === 1 ? unit.replace(/s$/, '') : unit}
            </Typography>
          </Box>
        </Box>
      )}
    </Box>
  );
}
