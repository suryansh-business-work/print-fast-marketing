import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, matchPath, useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Collapse,
  IconButton,
  InputBase,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  MenuList,
  Paper,
  Popper,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, type SxProps, type Theme } from '@mui/material/styles';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import { useAuth } from '../auth/AuthContext';
import { useFeatures } from '../features/FeaturesContext';
import Logo from '../components/Logo';
import { brand } from '../theme';
import { isGroup, NAV_ITEMS, type NavGroupItem, type NavItem, type NavLinkItem } from './navItems';

export const SIDEBAR_COLLAPSED_WIDTH = 76;
export const SIDEBAR_COLLAPSED_KEY = 'pf-sidebar-collapsed';
const GROUPS_KEY = 'pf-sidebar-groups';

export interface SidebarProps {
  onNavigate?: () => void;
  /** Desktop mini variant: icons only, with tooltips. */
  collapsed?: boolean;
  /** Shown on desktop only; omitted in the mobile drawer. */
  onToggleCollapse?: () => void;
}

const srOnly = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;

const isActive = (item: NavLinkItem, pathname: string) => !!matchPath({ path: item.to, end: !!item.end }, pathname);

function readGroups(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(GROUPS_KEY) || '{}');
    return v && typeof v === 'object' ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** Shared look of a top-level or nested nav row. */
const rowSx = (collapsed: boolean, nested = false): SxProps<Theme> => ({
  position: 'relative',
  borderRadius: 2.5,
  mb: 0.5,
  justifyContent: collapsed ? 'center' : 'flex-start',
  px: collapsed ? 1 : 2,
  pl: collapsed ? 1 : nested ? 4.5 : 2,
  py: nested ? 0.6 : undefined,
  color: alpha('#fff', 0.78),
  '& .MuiListItemIcon-root': { color: alpha('#fff', 0.6), minWidth: collapsed ? 0 : nested ? 34 : 40 },
  '&:hover': { bgcolor: alpha('#fff', 0.06), color: '#fff' },
  '&.Mui-focusVisible': { outline: '2px solid #fff', outlineOffset: -2 },
  '&.active, &.group-active': {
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
});

/** Mini-mode group: hover or focus opens a flyout menu with the children. */
function GroupFlyout({ group, active, onNavigate }: { group: NavGroupItem; active: boolean; onNavigate: () => void }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const menuId = `nav-flyout-${group.id}`;

  const cancelClose = () => window.clearTimeout(closeTimer.current);
  const show = () => {
    cancelClose();
    setOpen(true);
  };
  const hideSoon = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setOpen(false), 160);
  };
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const focusFirst = () => {
    setOpen(true);
    // The popper mounts on open; focus once it is in the DOM.
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
  };

  return (
    <Box
      component="li"
      sx={{ listStyle: 'none' }}
      onMouseEnter={show}
      onMouseLeave={hideSoon}
      onBlur={(e: React.FocusEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <Box ref={anchorRef}>
        <ListItemButton
          className={active ? 'group-active' : undefined}
          aria-label={group.label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) show();
          }}
          onClick={focusFirst}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault();
              focusFirst();
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          sx={rowSx(true)}
        >
          <ListItemIcon>{group.icon}</ListItemIcon>
        </ListItemButton>
      </Box>
      <Popper
        open={open}
        anchorEl={anchorRef.current}
        placement="right-start"
        disablePortal
        popperOptions={{ strategy: 'fixed' }}
        modifiers={[{ name: 'offset', options: { offset: [0, 8] } }]}
        sx={{ zIndex: (t) => t.zIndex.drawer + 2 }}
      >
        <Paper elevation={8} onMouseEnter={show} onMouseLeave={hideSoon} sx={{ minWidth: 210, py: 0.5, bgcolor: brand.navyDeep, color: '#fff', border: `1px solid ${alpha('#fff', 0.15)}` }}>
          <Typography id={`${menuId}-label`} sx={{ px: 2, pt: 1, pb: 0.5, fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: alpha('#fff', 0.72), fontWeight: 700 }}>
            {group.label}
          </Typography>
          <MenuList
            id={menuId}
            ref={menuRef}
            aria-labelledby={`${menuId}-label`}
            dense
            onKeyDown={(e) => {
              if (e.key === 'Escape' || e.key === 'ArrowLeft') {
                e.preventDefault();
                setOpen(false);
                anchorRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
              } else if (e.key === 'Tab') {
                setOpen(false);
              }
            }}
          >
            {group.children.map((child) => (
              <MenuItem
                key={child.to}
                component={NavLink}
                to={child.to}
                end={child.end}
                onClick={() => {
                  setOpen(false);
                  onNavigate();
                }}
                sx={{
                  gap: 1.5,
                  py: 1,
                  color: alpha('#fff', 0.85),
                  '& svg': { fontSize: 20, color: alpha('#fff', 0.6) },
                  '&:hover, &.Mui-focusVisible': { bgcolor: alpha('#fff', 0.1), color: '#fff' },
                  '&.active': { color: '#fff', fontWeight: 700, '& svg': { color: brand.red } },
                }}
              >
                {child.icon}
                {child.label}
              </MenuItem>
            ))}
          </MenuList>
        </Paper>
      </Popper>
    </Box>
  );
}

export default function Sidebar({ onNavigate, collapsed = false, onToggleCollapse }: SidebarProps) {
  const { can } = useAuth();
  const { on } = useFeatures();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState('');
  const [groupsOpen, setGroupsOpen] = useState<Record<string, boolean>>(readGroups);
  const searchRef = useRef<HTMLInputElement>(null);

  // Permissions are per link; a group shows when any child is visible.
  const allowed = useMemo(() => {
    // Feature switches (Settings → Advanced) hide links the same way.
    const ok = (i: NavLinkItem) => (!i.any || i.any.some(can)) && (!i.feature || on(i.feature));
    return NAV_ITEMS.flatMap<NavItem>((item) => {
      if (!isGroup(item)) return ok(item) ? [item] : [];
      const children = item.children.filter(ok);
      return children.length ? [{ ...item, children }] : [];
    });
  }, [can, on]);

  const needle = collapsed ? '' : query.trim().toLowerCase();
  const items = useMemo(() => {
    if (!needle) return allowed;
    return allowed.flatMap<NavItem>((item) => {
      if (!isGroup(item)) return item.label.toLowerCase().includes(needle) ? [item] : [];
      if (item.label.toLowerCase().includes(needle)) return [item];
      const children = item.children.filter((c) => c.label.toLowerCase().includes(needle));
      return children.length ? [{ ...item, children }] : [];
    });
  }, [allowed, needle]);
  const leaves = items.flatMap((i) => (isGroup(i) ? i.children : [i]));

  const setGroup = useCallback((id: string, open: boolean) => {
    setGroupsOpen((prev) => {
      if (prev[id] === open) return prev;
      const next = { ...prev, [id]: open };
      localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Opening a page inside a group expands that group.
  useEffect(() => {
    for (const item of NAV_ITEMS) {
      if (isGroup(item) && item.children.some((c) => isActive(c, pathname))) setGroup(item.id, true);
    }
  }, [pathname, setGroup]);

  const done = () => {
    setQuery('');
    onNavigate?.();
  };

  const go = (to: string) => {
    navigate(to);
    done();
  };

  const renderLink = (item: NavLinkItem, nested = false) => {
    const button = (
      <ListItemButton
        component={NavLink}
        to={item.to}
        end={item.end}
        onClick={done}
        aria-label={collapsed ? item.label : undefined}
        sx={rowSx(collapsed, nested)}
      >
        <ListItemIcon sx={nested ? { '& svg': { fontSize: 20 } } : undefined}>{item.icon}</ListItemIcon>
        {!collapsed && <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: 600, fontSize: nested ? 14 : 14.5 } } }} />}
        {!collapsed && item.badge && (
          <Box component="span" sx={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', px: 0.9, py: 0.2, borderRadius: 1, bgcolor: alpha('#fff', 0.14), color: alpha('#fff', 0.92) }}>
            {item.badge}
          </Box>
        )}
      </ListItemButton>
    );
    return (
      <Box component="li" key={item.to} sx={{ listStyle: 'none' }}>
        {collapsed ? (
          <Tooltip title={item.badge ? `${item.label} (${item.badge.toLowerCase()})` : item.label} placement="right">
            {button}
          </Tooltip>
        ) : (
          button
        )}
      </Box>
    );
  };

  const renderGroup = (group: NavGroupItem) => {
    const active = group.children.some((c) => isActive(c, pathname));
    if (collapsed) return <GroupFlyout key={group.id} group={group} active={active} onNavigate={() => onNavigate?.()} />;
    const open = needle ? true : !!groupsOpen[group.id];
    const listId = `nav-group-${group.id}`;
    return (
      <Box component="li" key={group.id} sx={{ listStyle: 'none' }}>
        <ListItemButton
          id={`${listId}-button`}
          className={active && !open ? 'group-active' : undefined}
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setGroup(group.id, !groupsOpen[group.id])}
          disabled={!!needle}
          sx={[rowSx(false) as object, { '&.Mui-disabled': { opacity: 1 } }]}
        >
          <ListItemIcon sx={active ? { color: `${brand.red} !important` } : undefined}>{group.icon}</ListItemIcon>
          <ListItemText primary={group.label} slotProps={{ primary: { sx: { fontWeight: 600, fontSize: 14.5, color: active ? '#fff' : undefined } } }} />
          <ExpandMoreIcon
            aria-hidden
            sx={{ fontSize: 20, color: alpha('#fff', 0.7), transition: 'transform 150ms', transform: open ? 'rotate(180deg)' : 'none', display: needle ? 'none' : undefined }}
          />
        </ListItemButton>
        <Collapse in={open} timeout="auto">
          <List id={listId} component="ul" disablePadding aria-labelledby={`${listId}-button`}>
            {group.children.map((child) => renderLink(child, true))}
          </List>
        </Collapse>
      </Box>
    );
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
                if (e.key === 'Enter' && leaves[0]) {
                  e.preventDefault();
                  go(leaves[0].to);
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
          <Box id="sidebar-search-help" sx={srOnly}>
            Filters the menu. Enter opens the first match, Escape clears.
          </Box>
          <Box aria-live="polite" sx={srOnly}>
            {needle ? `${leaves.length} menu item${leaves.length === 1 ? '' : 's'} found` : ''}
          </Box>
        </Box>
      )}

      {!collapsed && (
        <Typography sx={{ px: 3, pb: 1, fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: alpha('#fff', 0.72), fontWeight: 700 }}>
          Content manager
        </Typography>
      )}
      <Box component="nav" aria-label="Main" sx={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
        <List id="sidebar-nav" component="ul" sx={{ px: collapsed ? 1 : 1.5, pt: 0 }}>
          {items.length === 0 && (
            <Box component="li" sx={{ listStyle: 'none' }}>
              <Typography sx={{ px: 1.5, py: 1, fontSize: 14, color: alpha('#fff', 0.78) }}>No menu items match “{query}”.</Typography>
            </Box>
          )}
          {items.map((item) => (isGroup(item) ? renderGroup(item) : renderLink(item)))}
        </List>
      </Box>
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
