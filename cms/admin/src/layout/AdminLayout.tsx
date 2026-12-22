import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Avatar,
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import { useAuth } from '../auth/AuthContext';
import { brand, SIDEBAR_WIDTH } from '../theme';
import { isGroup, NAV_ITEMS } from './navItems';
import { SiteSwitcher } from '../features/SiteContext';
import HeaderClock from './HeaderClock';
import GlobalSearch from './GlobalSearch';
import Sidebar, { SIDEBAR_COLLAPSED_KEY, SIDEBAR_COLLAPSED_WIDTH } from './Sidebar';

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;

function initials(name: string, email: string) {
  const src = name?.trim() || email;
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

export default function AdminLayout() {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
  useEffect(() => localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0'), [collapsed]);
  const desktopWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH;
  const widthTransition = theme.transitions.create('width', { duration: theme.transitions.duration.shorter });
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const current = NAV_ITEMS.flatMap((i) => (isGroup(i) ? i.children : [i])).filter((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to))).pop();

  const handleLogout = async () => {
    setMenuAnchor(null);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Box sx={{ width: { md: desktopWidth }, flexShrink: { md: 0 }, transition: widthTransition }}>
        {isDesktop ? (
          <Drawer variant="permanent" open slotProps={{ paper: { sx: { width: desktopWidth, border: 0, overflowX: 'hidden', transition: widthTransition } } }}>
            <Sidebar collapsed={collapsed} onToggleCollapse={() => setCollapsed((c) => !c)} />
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            slotProps={{ paper: { sx: { width: SIDEBAR_WIDTH, border: 0 } } }}
          >
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </Drawer>
        )}
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <AppBar position="sticky" color="inherit" elevation={0} sx={{ bgcolor: '#fff', borderBottom: `1px solid ${brand.ink100}` }}>
          <Toolbar sx={{ gap: 1, minHeight: { xs: 60, sm: 64 } }}>
            {!isDesktop && (
              <IconButton edge="start" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
                <MenuIcon />
              </IconButton>
            )}
            <SiteSwitcher />
            <Typography variant="h6" sx={{ flex: 1, ml: 1 }} noWrap>
              {current?.label ?? 'PrintFast CMS'}
            </Typography>
            <GlobalSearch />
            <HeaderClock />
            <Button
                onClick={(e) => setMenuAnchor(e.currentTarget)}
                aria-haspopup="menu"
                aria-expanded={menuAnchor ? 'true' : undefined}
                color="inherit"
                sx={{ gap: 1.25, pl: 1, pr: 1.5, borderRadius: 999 }}
              >
                <Avatar aria-hidden sx={{ width: 32, height: 32, bgcolor: brand.redDark, color: '#fff', fontSize: 14, fontWeight: 700 }}>
                  {initials(user?.name ?? '', user?.email ?? '')}
                </Avatar>
                <Box component="span" sx={{ ...visuallyHidden, display: { sm: 'none' } }}>Account menu</Box>
                <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'left', lineHeight: 1.2 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{user?.name || user?.email}</Typography>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary', textTransform: 'capitalize' }}>{user?.role}</Typography>
                </Box>
              </Button>
            <Menu
              anchorEl={menuAnchor}
              open={!!menuAnchor}
              onClose={() => setMenuAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
              slotProps={{ paper: { sx: { mt: 1, minWidth: 220 } } }}
            >
              <Box sx={{ px: 2, py: 1 }}>
                <Typography sx={{ fontWeight: 600 }}>{user?.name}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {user?.email}
                </Typography>
              </Box>
              <Divider />
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  navigate('/settings/profile');
                }}
              >
                <ListItemIcon>
                  <PersonOutlineIcon fontSize="small" />
                </ListItemIcon>
                Profile
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  navigate('/settings/ai');
                }}
              >
                <ListItemIcon>
                  <SmartToyOutlinedIcon fontSize="small" />
                </ListItemIcon>
                AI connections
              </MenuItem>
              <MenuItem onClick={handleLogout}>
                <ListItemIcon>
                  <LogoutIcon fontSize="small" />
                </ListItemIcon>
                Sign out
              </MenuItem>
            </Menu>
          </Toolbar>
        </AppBar>
        <Box component="main" sx={{ flex: 1, p: { xs: 2, sm: 3, lg: 4 }, maxWidth: 1600, width: '100%', mx: 'auto' }}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}
