import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Box, Typography } from '@mui/material';
import ToggleOffOutlinedIcon from '@mui/icons-material/ToggleOffOutlined';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';

// Feature switches (Settings → Advanced). Keys: cms/server/src/lib/features.ts.
// A key the server did not send counts as on, so an older server never hides things.

export type FeatureFlags = Record<string, boolean>;

interface FeaturesState {
  flags: FeatureFlags;
  loaded: boolean;
  /** True when the feature and all of its parents are on. */
  on: (key: string) => boolean;
  reload: () => Promise<void>;
}

const FeaturesContext = createContext<FeaturesState | null>(null);

export function FeaturesProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [flags, setFlags] = useState<FeatureFlags>({});
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const r = await api.get<{ features: FeatureFlags }>('/features');
      setFlags(r.features ?? {});
    } catch {
      /* keep the last known state */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (user) void reload();
    else {
      setFlags({});
      setLoaded(false);
    }
  }, [user, reload]);

  const on = useCallback(
    (key: string) => {
      const parts = key.split('.');
      for (let i = 1; i <= parts.length; i++) if (flags[parts.slice(0, i).join('.')] === false) return false;
      return true;
    },
    [flags],
  );

  const value = useMemo(() => ({ flags, loaded, on, reload }), [flags, loaded, on, reload]);
  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>;
}

export function useFeatures() {
  const ctx = useContext(FeaturesContext);
  if (!ctx) throw new Error('useFeatures must be used inside FeaturesProvider');
  return ctx;
}

/** Shorthand: const liveOn = useFeature('pages.liveEditor'); */
export const useFeature = (key: string) => useFeatures().on(key);

export function FeatureOff({ name }: { name?: string }) {
  return (
    <Box sx={{ textAlign: 'center', py: 10, color: 'text.secondary' }}>
      <ToggleOffOutlinedIcon sx={{ fontSize: 48, mb: 1 }} />
      <Typography variant="h5" color="text.primary">
        {name ? `${name} is switched off` : 'This feature is switched off'}
      </Typography>
      <Typography sx={{ mt: 1 }}>An administrator turned it off in Settings → Advanced.</Typography>
    </Box>
  );
}

/** Route guard: renders the nested routes only when the feature is on. */
export function RequireFeature({ feature, name }: { feature: string; name?: string }) {
  const on = useFeature(feature);
  return on ? <Outlet /> : <FeatureOff name={name} />;
}
