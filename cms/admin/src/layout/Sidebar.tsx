import { useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Box, Button, IconButton, InputBase, List, ListItemButton, ListItemIcon, ListItemText, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import { useAuth } from '../auth/AuthContext';
import Logo from '../components/Logo';
import { brand } from '../theme';
import { NAV_ITEMS } from './navItems';

export const SIDEBAR_COLLAPSED_WIDTH = 76;
export const SIDEBAR_COLLAPSED_KEY = 'pf-sidebar-collapsed';

export interface SidebarProps {
  onNavigate?: () => void;
  /** Desktop mini variant: icons only, with tooltips. */
  collapsed?: boolean;
  /** Shown on desktop only; omitted in the mobile drawer. */
  onToggleCollapse?: () => void;
}

export default function Sidebar({ onNavigate, collapsed = false, onToggleCollapse }: SidebarProps) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const allowed = useMemo(() => NAV_ITEMS.filter((item) => !item.any || item.any.some(can)), [can]);
  const needle = collapsed ? '' : query.trim().toLowerCase();
  const items = needle ? allowed.filter((i) => i.label.toLowerCase().includes(needle)) : allowed;

  const go = (to: string) => {
    setQuery('');
    navigate(to);
    onNavigate?.();
  };

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: brand.navy, color: '#fff', overflowX: 'hidden' }}>
      <Box sx={{ px: collapsed ? 1 : 3, py: 2.5, display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start', minHeight: 72 }}>
        {collapsed ? (
          <Box
            role="img"
            aria-label="PrintFast"
            sx={{ width: 44, height: 44, borderRadius: 2.5, display: 'grid', placeItems: 'center', bgcolor: brand.red, fontFamily: '"Plus Jakarta Sans", Inter, sans-serif', fontWeight: 800, fontStyle: 'italic', fontSize: 18 }}
          >
            PF
          </Box>
        ) : (
          <Logo variant="onDark" height={44} />
        )}
      </Box>
      <Box sx={{ height: 3, mx: collapsed ? 1.5 : 3, mb: 2, borderRadius: 2, background: 'linear-gradient(90deg,#fcd116 0%,#6FD12E 35%,#1e88e5 70%,#7e57c2 100%)', opacity: 0.85 }} />

      {collapsed ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 1 }}>
          <Tooltip title="Search menu" placement="right">
            <IconButton
              aria-label="Search menu"
              onClick={() => {
                onToggleCollapse?.();
                setTimeout(() => searchRef.current?.focus(), 250);
              }}
              sx={{ color: alpha('#fff', 0.85), '&:hover': { bgcolor: alpha('#fff', 0.08) } }}
            >
              <SearchIcon />
            </IconButton>
          </Tooltip>
        </Box>
      ) : (
        <Box role="search" sx={{ px: 2, mb: 1.5 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              px: 1.5,
              borderRadius: 2.5,
              bgcolor: alpha('#fff', 0.08),
              border: `1px solid ${alpha('#fff', 0.2)}`,
              '&:focus-within': { borderColor: '#fff', bgcolor: alpha('#fff', 0.12) },
            }}
          >
            <SearchIcon fontSize="small" sx={{ color: alpha('#fff', 0.75) }} />
            <InputBase
              inputRef={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && items[0]) {
                  e.preventDefault();
                  go(items[0].to);
                } else if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              placeholder="Search menu"
              inputProps={{ 'aria-label': 'Search menu', 'aria-controls': 'sidebar-nav', 'aria-describedby': 'sidebar-search-help' }}
              sx={{ flex: 1, color: '#fff', fontSize: 14, py: 0.75, '& input::placeholder': { color: alpha('#fff', 0.75), opacity: 1 } }}
            />
            {query && (
              <IconButton size="small" aria-label="Clear menu search" onClick={() => setQuery('')} sx={{ color: alpha('#fff', 0.85), mr: -0.75 }}>
                <CloseIcon fontSize="small" />
              </IconButton>
            )}
          </Box>
          <Box id="sidebar-search-help" sx={{ border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' }}>
            Filters the menu. Enter opens the first match, Escape clears.
          </Box>
          <Box aria-live="polite" sx={{ border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' }}>
            {needle ? `${items.length} menu item${items.length === 1 ? '' : 's'} found` : ''}
          </Box>
        </Box>
      )}

      {!collapsed && (
        <Typography sx={{ px: 3, pb: 1, fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: alpha('#fff', 0.72), fontWeight: 700 }}>
          Content manager
        </Typography>
      )}
      <List id="sidebar-nav" component="nav" aria-label="Main" sx={{ px: collapsed ? 1 : 1.5, flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
        {items.length === 0 && (
          <Typography sx={{ px: 1.5, py: 1, fontSize: 14, color: alpha('#fff', 0.78) }}>No menu items match “{query}”.</Typography>
        )}
        {items.map((item) => {
          const button = (
            <ListItemButton
              key={item.to}
              component={NavLink}
              to={item.to}
              end={item.end}
              onClick={() => {
                setQuery('');
                onNavigate?.();
              }}
              aria-label={collapsed ? item.label : undefined}
              sx={{
                position: 'relative',
                borderRadius: 2.5,
                mb: 0.5,
                justifyContent: collapsed ? 'center' : 'flex-start',
                px: collapsed ? 1 : 2,
                color: alpha('#fff', 0.78),
                '& .MuiListItemIcon-root': { color: alpha('#fff', 0.6), minWidth: collapsed ? 0 : 40 },
                '&:hover': { bgcolor: alpha('#fff', 0.06), color: '#fff' },
                '&.active': {
                  bgcolor: alpha('#fff', 0.1),
                  color: '#fff',
                  '& .MuiListItemIcon-root': { color: brand.red },
                  '&::before': {
                    content: '""',
                    position: 'absolute',
                    left: collapsed ? -8 : -12,
                    top: 8,
                    bottom: 8,
                    width: 4,
                    borderRadius: '0 4px 4px 0',
                    bgcolor: brand.red,
                  },
                },
              }}
            >
              <ListItemIcon>{item.icon}</ListItemIcon>
              {!collapsed && <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: 600, fontSize: 14.5 } } }} />}
            </ListItemButton>
          );
          return collapsed ? (
            <Tooltip key={item.to} title={item.label} placement="right">
              {button}
            </Tooltip>
          ) : (
            button
          );
        })}
      </List>
      <Box sx={{ p: collapsed ? 1 : 2, display: 'grid', gap: 1 }}>
        {collapsed ? (
          <Tooltip title="View blog" placement="right">
            <IconButton href="/blog/" target="_blank" rel="noopener" aria-label="View blog (opens in a new tab)" sx={{ color: alpha('#fff', 0.85), justifySelf: 'center' }}>
              <OpenInNewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : (
          <Button
            fullWidth
            href="/blog/"
            target="_blank"
            rel="noopener"
            endIcon={<OpenInNewIcon fontSize="small" />}
            sx={{ color: alpha('#fff', 0.8), border: `1px solid ${alpha('#fff', 0.15)}`, '&:hover': { bgcolor: alpha('#fff', 0.06) } }}
          >
            View blog
          </Button>
        )}
        {onToggleCollapse && (
          <Tooltip title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} placement="right">
            <IconButton
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
              aria-controls="sidebar-nav"
              sx={{ color: alpha('#fff', 0.85), justifySelf: collapsed ? 'center' : 'end', '&:hover': { bgcolor: alpha('#fff', 0.08) } }}
            >
              {collapsed ? <KeyboardDoubleArrowRightIcon /> : <KeyboardDoubleArrowLeftIcon />}
            </IconButton>
          </Tooltip>
        )}
      </Box>
    </Box>
  );
}
