import { useEffect, useMemo, useState } from 'react';
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material';
import MyLocationOutlinedIcon from '@mui/icons-material/MyLocationOutlined';
import { deviceZone, describeZone, matchesZone, nowIn, zoneOptions, type ZoneOption } from '../utils/timeZones';

/** Search "india", "kolkata", "+5:30" or "pacific"; shows what time it is there right now. */
export default function TimeZonePicker({
  value,
  onChange,
  language,
  error,
  helperText,
  disabled,
  label = 'Time zone',
}: {
  value: string;
  onChange: (id: string) => void;
  language?: string;
  error?: boolean;
  helperText?: React.ReactNode;
  disabled?: boolean;
  label?: string;
}) {
  const options = useMemo(zoneOptions, []);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const selected = value ? describeZone(value) : null;
  const device = deviceZone();
  const now = useMemo(() => (value ? nowIn(value, language) : ''), [value, language, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Box>
      <Autocomplete<ZoneOption, false, true>
        disableClearable
        disabled={disabled}
        options={options}
        value={selected ?? options[0]}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        getOptionLabel={(o) => o.label}
        groupBy={(o) => o.offset}
        filterOptions={(all, state) => (state.inputValue.trim() && state.inputValue !== (selected?.label ?? '') ? all.filter((o) => matchesZone(o, state.inputValue)) : all)}
        onChange={(_, v) => onChange(v.id)}
        renderOption={(props, o) => {
          const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
          return (
            <li key={key} {...rest}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600 }} noWrap>
                  {o.name}
                  {o.id !== 'UTC' ? ` · ${o.city}` : ''}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {o.id} · {o.offset}
                </Typography>
              </Box>
            </li>
          );
        }}
        renderInput={(p) => (
          <TextField
            {...p}
            label={label}
            error={error}
            helperText={
              helperText ?? (
                <>
                  {selected ? `${selected.id} · ${selected.offset}` : ''}
                  {now ? ` · it is ${now} there` : ''}
                </>
              )
            }
          />
        )}
      />
      {device && device !== value && !disabled && (
        <Button size="small" startIcon={<MyLocationOutlinedIcon />} onClick={() => onChange(device)} sx={{ mt: 0.5 }}>
          Use this device’s zone ({describeZone(device).city})
        </Button>
      )}
    </Box>
  );
}
