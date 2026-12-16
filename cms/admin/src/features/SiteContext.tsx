import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Divider,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Typography,
} from '@mui/material';
import LanguageIcon from '@mui/icons-material/Language';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CheckIcon from '@mui/icons-material/Check';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { brand } from '../theme';

// The website the admin is working on, picked in the top bar. Pages, navigation,
// robots/sitemap and redirects open on this site; it is remembered per browser.

export type SiteKey = 'main' | 'shop';

export const SITES: Array<{ key: SiteKey; label: string; host: string; url: string; icon: React.ReactNode }> = [
  { key: 'main', label: 'Main website', host: 'print-fast.com', url: 'https://print-fast.com/', icon: <LanguageIcon fontSize="small" /> },
  { key: 'shop', label: 'Shop', host: 'shop.print-fast.com', url: 'https://shop.print-fast.com/', icon: <StorefrontOutlinedIcon fontSize="small" /> },
];

const KEY = 'pf-current-site';

interface SiteState {
  site: SiteKey;
  setSite: (s: SiteKey) => void;
  info: (typeof SITES)[number];
}

const SiteContext = createContext<SiteState | null>(null);

export function SiteProvider({ children }: { children: React.ReactNode }) {
  const [site, set] = useState<SiteKey>(() => (localStorage.getItem(KEY) === 'shop' ? 'shop' : 'main'));
  const setSite = useCallback((s: SiteKey) => {
    localStorage.setItem(KEY, s);
    set(s);
  }, []);
  const value = useMemo(() => ({ site, setSite, info: SITES.find((s) => s.key === site)! }), [site, setSite]);
  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite() {
  const ctx = useContext(SiteContext);
  if (!ctx) throw new Error('useSite must be used inside SiteProvider');
  return ctx;
}

/** Top-bar switcher between print-fast.com and shop.print-fast.com. */
export function SiteSwitcher() {
  const { site, setSite, info } = useSite();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  return (
    <>
      <Button
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={anchor ? 'true' : undefined}
        aria-label={`Website: ${info.host}. Change website`}
        color="inherit"
        endIcon={<ExpandMoreIcon />}
        sx={{ borderRadius: 999, border: `1px solid ${brand.ink200}`, px: 1.5, gap: 0.5, textTransform: 'none', bgcolor: site === 'shop' ? '#fff7ed' : brand.ink50 }}
      >
        <Box component="span" sx={{ display: 'inline-flex', color: site === 'shop' ? '#c2410c' : brand.navy }}>
          {info.icon}
        </Box>
        <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' }, fontWeight: 600, fontSize: 14 }}>
          {info.host}
        </Box>
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { sx: { mt: 1, minWidth: 280 } } }}
      >
        <Typography variant="overline" color="text.secondary" sx={{ px: 2 }}>
          Working on
        </Typography>
        {SITES.map((s) => (
          <MenuItem
            key={s.key}
            selected={s.key === site}
            onClick={() => {
              setSite(s.key);
              setAnchor(null);
            }}
          >
            <ListItemIcon>{s.icon}</ListItemIcon>
            <ListItemText primary={s.label} secondary={s.host} />
            {s.key === site && <CheckIcon fontSize="small" color="primary" sx={{ ml: 2 }} />}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem component="a" href={info.url} target="_blank" rel="noopener" onClick={() => setAnchor(null)}>
          <ListItemIcon>
            <OpenInNewIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={`Open ${info.host}`} secondary="In a new tab" />
        </MenuItem>
      </Menu>
    </>
  );
}
