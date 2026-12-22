import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Divider, Popover, Typography } from '@mui/material';
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar';
import AccessTimeOutlinedIcon from '@mui/icons-material/AccessTimeOutlined';
import dayjs, { type Dayjs } from 'dayjs';
import { useFeatures } from '../features/FeaturesContext';
import { getDisplayPreferences, subscribeDisplayPreferences } from '../utils/format';
import { deviceZone, describeZone } from '../utils/timeZones';

/** Ticks once a second, aligned to the clock so the seconds change on the second. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

function fmt(at: Date, zone: string | undefined, language: string | undefined, opts: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(language, { ...opts, timeZone: zone }).format(at);
  } catch {
    return new Intl.DateTimeFormat(undefined, opts).format(at);
  }
}

/**
 * The portal's clock, in the site's time zone (Settings → Site preferences → Language & time).
 * Click it for a month calendar and the zone's name; a different device time is called out.
 */
export default function HeaderClock() {
  const { on } = useFeatures();
  const display = useSyncExternalStore(subscribeDisplayPreferences, getDisplayPreferences);
  const now = useNow();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [picked, setPicked] = useState<Dayjs | null>(null);

  if (!on('header.clock')) return null;

  const zone = display.timeZone || deviceZone();
  const language = display.language;
  const time = fmt(now, zone, language, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const date = fmt(now, zone, language, { weekday: 'short', day: 'numeric', month: 'short' });
  const fullDate = fmt(now, zone, language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const info = describeZone(zone);
  const device = deviceZone();
  const deviceDiffers = display.timeZone && device !== zone && describeZone(device).offsetMinutes !== info.offsetMinutes;
  const calendarOn = on('header.clock.calendar');

  // The calendar shows the site's "today", not the device's.
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

  const face = (
    <>
      <AccessTimeOutlinedIcon sx={{ fontSize: 18, color: 'text.secondary', display: { xs: 'none', sm: 'block' } }} />
      <Box component="span" sx={{ display: { xs: 'none', md: 'inline' }, color: 'text.secondary' }}>
        {date}
      </Box>
      <Box component="time" dateTime={now.toISOString()} sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, whiteSpace: 'nowrap' }}>
        {time}
      </Box>
    </>
  );
  const faceSx = { display: 'flex', alignItems: 'center', gap: 1, fontSize: 14, color: 'text.primary', px: 1.25, py: 0.5, borderRadius: 2 } as const;

  return (
    <>
      {calendarOn ? (
        <Button
          color="inherit"
          onClick={(e) => setAnchor(e.currentTarget)}
          aria-haspopup="dialog"
          aria-expanded={anchor ? 'true' : undefined}
          aria-label={`${fullDate}, ${time}, ${info.name}. Open calendar`}
          sx={{ ...faceSx, textTransform: 'none', fontWeight: 400, minWidth: 0 }}
        >
          {face}
        </Button>
      ) : (
        <Box role="timer" aria-label={`${fullDate}, ${time}`} sx={faceSx}>
          {face}
        </Box>
      )}
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => {
          setAnchor(null);
          setPicked(null);
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 1, width: 340, maxWidth: 'calc(100vw - 24px)' } } }}
      >
        <Box sx={{ px: 2, pt: 2, pb: 1 }}>
          <Typography sx={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{time}</Typography>
          <Typography color="text.secondary">{fullDate}</Typography>
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {info.name}
            {info.id !== 'UTC' ? ` · ${info.city}` : ''} ({info.offset})
          </Typography>
          {deviceDiffers && (
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
              Your device is on {describeZone(device).name} ({fmt(now, device, language, { hour: 'numeric', minute: '2-digit' })}).
            </Typography>
          )}
        </Box>
        <Divider />
        {/* Browse any month and tap a day to highlight it; nothing is saved. Today stays ringed. */}
        <DateCalendar value={picked} onChange={(d) => setPicked(d)} referenceDate={dayjs(todayKey)} showDaysOutsideCurrentMonth fixedWeekNumber={6} sx={{ width: '100%' }} />
        <Divider />
        <Box sx={{ p: 1, display: 'flex', alignItems: 'center' }}>
          <Button size="small" onClick={() => setPicked(dayjs(todayKey))} disabled={picked?.format('YYYY-MM-DD') === todayKey}>
            Today
          </Button>
          <Box sx={{ flex: 1 }} />
          <Button component={RouterLink} to="/settings/preferences" size="small" onClick={() => setAnchor(null)}>
            Change time zone
          </Button>
        </Box>
      </Popover>
    </>
  );
}
