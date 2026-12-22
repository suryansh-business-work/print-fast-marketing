import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Autocomplete, Box, Card, InputAdornment, Tab, Tabs, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import Highlight from '../../components/Highlight';
import { searchSettings, settingsPath, type SettingsHit } from '../../utils/settingsSearch';
import PageHeader from '../../components/PageHeader';
import { useAuth } from '../../auth/AuthContext';
import { useFeatures } from '../../features/FeaturesContext';
import { TAB_META, type TabMeta } from './settingsMeta';
import ReportsTab from './ReportsTab';
import MediaStorageTab from './MediaStorageTab';
import GeneralTab from './GeneralTab';
import PreferencesTab from './PreferencesTab';
import SmtpTab from './SmtpTab';
import BlogTab from './BlogTab';
import SslTab from './SslTab';
import FormsTab from './FormsTab';
import AdminsTab from './AdminsTab';
import ServerTab from './ServerTab';
import ProfileTab from './ProfileTab';
import AiConnectionsTab from './AiConnectionsTab';
import OpenAiTab from './OpenAiTab';
import SeoTab from './seo/SeoTab';
import SiteFilesTab from './SiteFilesTab';
import TrackingTab from './TrackingTab';
import DomainsTab from './DomainsTab';
import RedirectsTab from './RedirectsTab';
import AdvancedTab from './AdvancedTab';

interface TabDef extends TabMeta {
  element: React.ReactNode;
}

// Labels, permissions and feature switches live in settingsMeta.ts (shared with the search boxes).
const ELEMENTS: Record<string, React.ReactNode> = {
  general: <GeneralTab />,
  preferences: <PreferencesTab />,
  blog: <BlogTab />,
  smtp: <SmtpTab />,
  forms: <FormsTab />,
  reports: <ReportsTab />,
  seo: <SeoTab />,
  files: <SiteFilesTab />,
  redirects: <RedirectsTab />,
  tracking: <TrackingTab />,
  storage: <MediaStorageTab />,
  ssl: <SslTab />,
  domains: <DomainsTab />,
  openai: <OpenAiTab />,
  admins: <AdminsTab />,
  server: <ServerTab />,
  ai: <AiConnectionsTab />,
  profile: <ProfileTab />,
  advanced: <AdvancedTab />,
};
const TABS: TabDef[] = TAB_META.map((m) => ({ ...m, element: ELEMENTS[m.key] }));

/** ?af=1 reveals the Advanced tab; links between tabs keep it. */
const useAf = () => {
  const [params] = useSearchParams();
  return params.get('af') === '1';
};

function useTabs() {
  const { can } = useAuth();
  const { on } = useFeatures();
  const af = useAf();
  return TABS.filter((t) => (!t.perm || can(t.perm)) && (!t.feature || on(t.feature)) && (!t.hidden || af));
}

/** /settings and /settings?tab=ai → /settings/<tab> (deep links). */
// eslint-disable-next-line react-refresh/only-export-components
export function SettingsIndex() {
  const [params] = useSearchParams();
  const tabs = useTabs();
  const af = useAf();
  const wanted = params.get('tab');
  const tab = tabs.find((t) => t.key === wanted) ?? tabs[0];
  return <Navigate to={`/settings/${tab.key}${af ? '?af=1' : ''}`} replace />;
}

/** Search box above the tabs: jumps to a tab, or to one section inside it. */
function SettingsSearch({ af }: { af: boolean }) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const { on } = useFeatures();
  const [input, setInput] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(input), 150);
    return () => window.clearTimeout(id);
  }, [input]);
  const options = useMemo(() => searchSettings(debounced, { can, on, advanced: af }, 10), [debounced, can, on, af]);
  if (!on('search.settings')) return null;
  return (
    <Autocomplete<SettingsHit, false, true, false>
      options={options}
      value={null as unknown as SettingsHit}
      inputValue={input}
      onInputChange={(_, v, reason) => reason !== 'reset' && setInput(v)}
      filterOptions={(o) => o}
      getOptionLabel={(o) => o.title}
      isOptionEqualToValue={(a, b) => a.key === b.key}
      noOptionsText={debounced.trim() ? 'No setting matches that' : 'Type to search settings'}
      onChange={(_, hit) => {
        if (!hit) return;
        setInput('');
        navigate(settingsPath(hit, af));
      }}
      blurOnSelect
      clearOnBlur
      sx={{ width: { xs: '100%', sm: 340 } }}
      renderOption={(props, o) => {
        const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
        return (
          <li key={key} {...rest}>
            <Box sx={{ minWidth: 0 }}>
              <Typography noWrap><Highlight text={o.title} query={debounced} /></Typography>
              <Typography variant="caption" color="text.secondary" noWrap>{o.trail}</Typography>
            </Box>
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          size="small"
          placeholder="Search settings…"
          slotProps={{
            ...params.slotProps,
            htmlInput: { ...(params.slotProps?.htmlInput as object), 'aria-label': 'Search settings' },
            input: {
              ...(params.slotProps?.input as object),
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
        />
      )}
    />
  );
}

/** /settings/ssl#certificates: scroll to the section once its tab has rendered. */
function useScrollToHash(tabKey: string | undefined) {
  const { hash } = useLocation();
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (!id) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const el = document.getElementById(id);
      if (el) {
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
        // A visible cue of where you landed; with reduced motion it stays still, and focus moves there for screen readers.
        if (calm) el.style.outline = '3px solid #8a1a21';
        else el.animate([{ boxShadow: '0 0 0 3px rgba(232,36,47,.45)' }, { boxShadow: '0 0 0 0 rgba(232,36,47,0)' }], { duration: 1600 });
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: true });
        if (calm) window.setTimeout(() => (el.style.outline = ''), 2500);
        window.clearInterval(timer);
      } else if (++tries > 20) window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, [hash, tabKey]);
}

export default function SettingsPage() {
  const { tab } = useParams();
  const navigate = useNavigate();
  const af = useAf();
  const tabs = useTabs();
  useScrollToHash(tab);
  const current = tabs.find((t) => t.key === tab);
  const suffix = af ? '?af=1' : '';

  if (!current) return <Navigate to={`/settings/${tabs[0].key}${suffix}`} replace />;

  return (
    <>
      <PageHeader title={current.title ?? 'Settings'} subtitle={current.subtitle ?? 'Site configuration, email delivery, admin users and server health.'} actions={<SettingsSearch af={af} />} />
      <Card sx={{ mb: 3 }}>
        <Tabs value={current.key} onChange={(_, v) => navigate(`/settings/${v}${suffix}`)} variant="scrollable" scrollButtons="auto" aria-label="Settings sections" sx={{ px: 1 }}>
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key} label={t.label} />
          ))}
        </Tabs>
      </Card>
      <Box>{current.element}</Box>
    </>
  );
}
