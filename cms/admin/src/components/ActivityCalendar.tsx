import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Chip, IconButton, Skeleton, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { api, errorMessage } from '../api/client';
import type { ActivityEvent } from '../types';
import { brand } from '../theme';
import { NEUTRAL, SERIES } from './charts/palette';

interface ActivityResponse {
  month: string;
  timeZone: string;
  events: ActivityEvent[];
  truncated: boolean;
}

/** The kinds fold into four groups so the legend stays short; each event still names its own kind. */
const GROUPS = [
  { key: 'submission', label: 'Form submissions', color: SERIES[0] },
  { key: 'published', label: 'Published', color: SERIES[1] },
  { key: 'scheduled', label: 'Scheduled', color: SERIES[2] },
  { key: 'other', label: 'Edits & media', color: NEUTRAL },
] as const;
type GroupKey = (typeof GROUPS)[number]['key'];

const KIND: Record<ActivityEvent['kind'], { label: string; group: GroupKey }> = {
  submission: { label: 'Form submission', group: 'submission' },
  'post-published': { label: 'Post published', group: 'published' },
  'page-published': { label: 'Page published', group: 'published' },
  'post-scheduled': { label: 'Post scheduled to go live', group: 'scheduled' },
  edit: { label: 'Edited', group: 'other' },
  media: { label: 'Media uploaded', group: 'other' },
};
const groupColor = (g: GroupKey) => GROUPS.find((x) => x.key === g)!.color;

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const pad = (n: number) => String(n).padStart(2, '0');
function todayIn(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}
function dayTitle(day: string): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
}
function timeOf(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

/** A month at a glance: coloured dots on each day with activity; pick a day to read what happened. */
export default function ActivityCalendar({ timeZone: fallbackZone }: { timeZone?: string }) {
  const zone = fallbackZone || 'UTC';
  const today = todayIn(zone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string>(today);
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<ActivityResponse>(`/dashboard/activity?month=${month}`)
      .then((r) => !cancelled && setData(r))
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [month]);

  const byDay = useMemo(() => {
    const map = new Map<string, ActivityEvent[]>();
    for (const e of data?.events ?? []) {
      const list = map.get(e.day) ?? [];
      list.push(e);
      map.set(e.day, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.at.localeCompare(b.at));
    return map;
  }, [data]);

  const cells = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${pad(i + 1)}`)];
  }, [month]);

  const events = (selected.startsWith(month) ? byDay.get(selected) : undefined) ?? [];
  const monthTotal = data?.events.length ?? 0;

  const go = (by: number) => {
    const next = shiftMonth(month, by);
    setMonth(next);
    setSelected(next === today.slice(0, 7) ? today : `${next}-01`);
  };

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 2 }}>
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography variant="h6" component="h2" sx={{ fontSize: '1rem' }}>
              Activity calendar
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {loading ? 'Loading…' : monthTotal ? `${monthTotal.toLocaleString('en-US')} ${monthTotal === 1 ? 'event' : 'events'} in ${monthTitle(month)}` : `Nothing happened in ${monthTitle(month)}`}
              {' · times in '}
              {zone}
            </Typography>
          </Box>
          <Button size="small" onClick={() => { setMonth(today.slice(0, 7)); setSelected(today); }} disabled={month === today.slice(0, 7) && selected === today}>
            Today
          </Button>
          <IconButton aria-label="Previous month" size="small" onClick={() => go(-1)}>
            <ChevronLeftIcon />
          </IconButton>
          <Typography sx={{ fontWeight: 600, minWidth: 130, textAlign: 'center' }} aria-live="polite">
            {monthTitle(month)}
          </Typography>
          <IconButton aria-label="Next month" size="small" onClick={() => go(1)}>
            <ChevronRightIcon />
          </IconButton>
        </Box>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {data?.truncated && (
          <Alert severity="info" sx={{ mb: 2 }}>
            This month is very busy, so only the most recent items of each kind are shown.
          </Alert>
        )}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.25fr) minmax(0, 1fr)' }, gap: { xs: 2, md: 3 } }}>
          <Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0.5, mb: 0.5 }}>
              {WEEKDAYS.map((d) => (
                <Typography key={d} variant="caption" color="text.secondary" sx={{ textAlign: 'center', fontWeight: 600 }}>
                  {d}
                </Typography>
              ))}
            </Box>
            {loading && !data ? (
              <Skeleton variant="rounded" height={260} />
            ) : (
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0.5 }}>
                {cells.map((day, i) => {
                  if (!day) return <Box key={`blank-${i}`} />;
                  const list = byDay.get(day) ?? [];
                  const groups = GROUPS.filter((g) => list.some((e) => KIND[e.kind].group === g.key));
                  const isToday = day === today;
                  const isSelected = day === selected;
                  const label = `${dayTitle(day)}: ${list.length ? `${list.length} ${list.length === 1 ? 'event' : 'events'}` : 'no activity'}`;
                  return (
                    <Tooltip key={day} title={label} placement="top" arrow enterDelay={400}>
                      <Box
                        component="button"
                        type="button"
                        aria-label={label}
                        aria-pressed={isSelected}
                        onClick={() => setSelected(day)}
                        sx={{
                          font: 'inherit',
                          cursor: 'pointer',
                          minHeight: { xs: 44, sm: 52 },
                          p: 0.5,
                          borderRadius: 2,
                          border: '1px solid',
                          borderColor: isSelected ? 'primary.main' : 'transparent',
                          bgcolor: isSelected ? 'action.selected' : list.length ? 'action.hover' : 'transparent',
                          color: 'text.primary',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          '&:hover': { bgcolor: 'action.selected' },
                          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 },
                        }}
                      >
                        <Box
                          component="span"
                          sx={{
                            fontSize: 13,
                            fontWeight: isToday ? 700 : 500,
                            lineHeight: '22px',
                            minWidth: 22,
                            borderRadius: '11px',
                            ...(isToday ? { bgcolor: brand.navy, color: '#fff' } : {}),
                          }}
                        >
                          {Number(day.slice(8))}
                        </Box>
                        <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '3px', minHeight: 12 }}>
                          {groups.map((g) => (
                            <Box key={g.key} component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: g.color, boxShadow: '0 0 0 1.5px #fff' }} />
                          ))}
                          {list.length > 1 && (
                            <Typography component="span" sx={{ fontSize: 10.5, color: 'text.secondary', lineHeight: 1 }}>
                              {list.length}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    </Tooltip>
                  );
                })}
              </Box>
            )}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mt: 1.5 }}>
              {GROUPS.map((g) => (
                <Box key={g.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: g.color }} />
                  <Typography variant="caption" color="text.secondary">
                    {g.label}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>

          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600, mb: 0.5 }}>{dayTitle(selected)}</Typography>
            {events.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {loading ? 'Loading…' : 'No activity on this day.'}
              </Typography>
            ) : (
              <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 0.5, maxHeight: 320, overflowY: 'auto' }}>
                {events.map((e) => {
                  const meta = KIND[e.kind];
                  const body = (
                    <>
                      <Box sx={{ width: 4, alignSelf: 'stretch', borderRadius: 2, bgcolor: groupColor(meta.group), flexShrink: 0 }} />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                          {e.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" noWrap component="div">
                          {meta.label}
                          {e.detail ? ` · ${e.detail}` : ''}
                        </Typography>
                      </Box>
                      <Chip size="small" variant="outlined" label={timeOf(e.at, zone)} />
                    </>
                  );
                  const sx = { display: 'flex', gap: 1.25, alignItems: 'center', p: 1, borderRadius: 2, color: 'inherit', textDecoration: 'none', '&:hover': { bgcolor: 'action.hover' } } as const;
                  return (
                    <Box component="li" key={e.id}>
                      {e.href ? (
                        <Box component={RouterLink} to={e.href} sx={sx}>
                          {body}
                        </Box>
                      ) : (
                        <Box sx={sx}>{body}</Box>
                      )}
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
