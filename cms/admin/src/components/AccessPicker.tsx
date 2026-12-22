import { useMemo, useState } from 'react';
import { Box, Checkbox, Chip, Collapse, FormControlLabel, Link, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import type { AccessGroup, AccessPreset } from '../types';

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * What an AI connection may do: a preset (full access, content editor, read only) or a hand-picked
 * list of actions. value null = full access.
 */
export default function AccessPicker({
  value,
  onChange,
  groups,
  presets,
}: {
  value: string[] | null;
  onChange: (v: string[] | null) => void;
  groups: Pick<AccessGroup, 'key' | 'area' | 'label' | 'description' | 'risky'>[];
  presets: AccessPreset[];
}) {
  const preset = presets.find((p) => (p.groups === null ? value === null : value !== null && sameSet(p.groups, value)))?.key ?? 'custom';
  const [showCustom, setShowCustom] = useState(preset === 'custom');
  const areas = useMemo(() => {
    const map = new Map<string, typeof groups>();
    for (const g of groups) map.set(g.area, [...(map.get(g.area) ?? []), g]);
    return Array.from(map.entries());
  }, [groups]);
  const chosen = value ?? groups.map((g) => g.key);
  const current = presets.find((p) => p.key === preset);
  const customOpen = showCustom || preset === 'custom';

  const toggle = (key: string) => {
    const base = value ?? groups.map((g) => g.key);
    onChange(base.includes(key) ? base.filter((k) => k !== key) : [...base, key]);
  };

  return (
    <Box>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={preset}
        onChange={(_, k: string | null) => {
          if (!k) return;
          if (k === 'custom') return setShowCustom(true);
          const p = presets.find((x) => x.key === k);
          if (p) {
            onChange(p.groups);
            setShowCustom(false);
          }
        }}
        aria-label="Access level"
        sx={{ flexWrap: 'wrap', gap: 0.5, '& .MuiToggleButton-root': { borderRadius: '8px !important', border: '1px solid', borderColor: 'divider', textTransform: 'none' } }}
      >
        {presets.map((p) => (
          <ToggleButton key={p.key} value={p.key}>
            {p.label}
          </ToggleButton>
        ))}
        <ToggleButton value="custom">Pick actions</ToggleButton>
      </ToggleButtonGroup>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {current?.description ?? `${chosen.length} of ${groups.length} actions allowed.`}
      </Typography>
      {preset !== 'custom' && !customOpen && (
        <Link component="button" type="button" variant="body2" onClick={() => setShowCustom(true)} sx={{ mt: 0.5 }}>
          Choose exactly which actions
        </Link>
      )}
      <Collapse in={customOpen} unmountOnExit>
        <Box sx={{ mt: 1.5, display: 'grid', gap: 1.5, maxHeight: 340, overflowY: 'auto', pr: 0.5 }}>
          {areas.map(([area, list]) => (
            <Box key={area}>
              <Typography variant="overline" color="text.secondary">
                {area}
              </Typography>
              {list.map((g) => (
                <FormControlLabel
                  key={g.key}
                  sx={{ display: 'flex', alignItems: 'flex-start', m: 0, '& .MuiCheckbox-root': { py: 0.5 } }}
                  control={<Checkbox size="small" checked={chosen.includes(g.key)} onChange={() => toggle(g.key)} />}
                  label={
                    <Box sx={{ pt: 0.5 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {g.label}
                        {g.risky && <Chip size="small" label="changes things" variant="outlined" sx={{ ml: 1, height: 20, fontSize: 11, color: '#7a4100', borderColor: '#7a4100' }} />}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {g.description}
                      </Typography>
                    </Box>
                  }
                />
              ))}
            </Box>
          ))}
        </Box>
      </Collapse>
    </Box>
  );
}
