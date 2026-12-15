import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Avatar,
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import MenuIcon from '@mui/icons-material/Menu';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import { useAuth } from '../auth/AuthContext';
import Logo from '../components/Logo';
import { brand, SIDEBAR_WIDTH } from '../theme';
import { NAV_ITEMS } from './navItems';

function initials(name: string, email: string) {
  const src = name?.trim() || email;
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useAuth();
  const items = NAV_ITEMS.filter((item) => !item.any || item.any.some(can));

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: brand.navy, color: '#fff' }}>
      <Box sx={{ px: 3, py: 2.5, display: 'flex', alignItems: 'center', minHeight: 72 }}>
        <Logo variant="onDark" height={44} />
      </Box>
      <Box sx={{ height: 3, mx: 3, mb: 2, borderRadius: 2, background: 'linear-gradient(90deg,#fcd116 0%,#6FD12E 35%,#1e88e5 70%,#7e57c2 100%)', opacity: 0.85 }} />
      <Typography sx={{ px: 3, pb: 1, fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: alpha('#fff', 0.45), fontWeight: 700 }}>
        Content manager
      </Typography>
      <List sx={{ px: 1.5, flex: 1 }}>
        {items.map((item) => (
          <ListItemButton
            key={item.to}
            component={NavLink}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            sx={{
              position: 'relative',
              borderRadius: 2.5,
              mb: 0.5,
              color: alpha('#fff', 0.78),
              '& .MuiListItemIcon-root': { color: alpha('#fff', 0.6), minWidth: 40 },
              '&:hover': { bgcolor: alpha('#fff', 0.06), color: '#fff' },
              '&.active': {
                bgcolor: alpha('#fff', 0.1),
                color: '#fff',
                '& .MuiListItemIcon-root': { color: brand.red },
                '&::before': {
                  content: '""',
                  position: 'absolute',
                  left: -12,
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
            <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: 600, fontSize: 14.5 } } }} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ p: 2 }}>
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
      </Box>
    </Box>
  );
}

export default function AdminLayout() {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const current = NAV_ITEMS.filter((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to))).pop();

  const handleLogout = async () => {
    setMenuAnchor(null);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Box component="nav" sx={{ width: { md: SIDEBAR_WIDTH }, flexShrink: { md: 0 } }}>
        {isDesktop ? (
          <Drawer variant="permanent" open slotProps={{ paper: { sx: { width: SIDEBAR_WIDTH, border: 0 } } }}>
            <Sidebar />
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
            <Typography variant="h6" sx={{ flex: 1 }} noWrap>
              {current?.label ?? 'PrintFast CMS'}
            </Typography>
            <Tooltip title="Account">
              <Button
                onClick={(e) => setMenuAnchor(e.currentTarget)}
                color="inherit"
                sx={{ gap: 1.25, pl: 1, pr: 1.5, borderRadius: 999 }}
              >
                <Avatar sx={{ width: 32, height: 32, bgcolor: brand.red, fontSize: 14, fontWeight: 700 }}>
                  {initials(user?.name ?? '', user?.email ?? '')}
                </Avatar>
                <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'left', lineHeight: 1.2 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{user?.name || user?.email}</Typography>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary', textTransform: 'capitalize' }}>{user?.role}</Typography>
                </Box>
              </Button>
            </Tooltip>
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
